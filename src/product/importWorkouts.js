import { mapImportGraphs } from '../../shared/workoutCsvImport.js';

async function owner(client, id) {
  const { data, error } = await client.auth.getUser();
  if (error || !id || data?.user?.id !== id) throw new Error('Your account changed or expired. Restart the import after signing in.');
}
export async function previewImport(client, userId, parsed, mappings, catalog, signal) {
  signal?.throwIfAborted(); await owner(client, userId);
  const graphs = await mapImportGraphs(parsed, mappings, catalog, userId);
  const existing = new Set();
  for (let i = 0; i < graphs.length; i += 50) {
    signal?.throwIfAborted();
    let query = client.from('workout_sessions').select('id,user_id').eq('user_id', userId).in('id', graphs.slice(i, i + 50).map(g => g.id));
    if (signal) query = query.abortSignal(signal);
    const { data, error } = await query;
    if (error || !Array.isArray(data)) throw new Error('Duplicate check failed. Check your connection and retry.');
    for (const row of data) { if (row.user_id !== userId) throw new Error('Ownership check failed.'); existing.add(row.id); }
  }
  await owner(client, userId); signal?.throwIfAborted();
  return { userId, graphs, existing: [...existing], signature: JSON.stringify(graphs) };
}

/** One atomic insert-only RPC per workout. Cancellation stops BETWEEN graphs. */
export async function commitImport(client, userId, preview, { confirmed = false, signal, onProgress = () => {} } = {}) {
  if (!confirmed || preview.userId !== userId || JSON.stringify(preview.graphs) !== preview.signature) throw new Error('Review and explicitly confirm an unchanged preview.');
  const result = { imported: 0, skipped: 0, failed: 0, uncertain: 0, remaining: preview.graphs.length, cancelled: false, errors: [] };
  for (const graph of preview.graphs) {
    if (signal?.aborted) { result.cancelled = true; break; }
    try { await owner(client, userId); } catch (error) { result.errors.push(error.message); break; }
    if (signal?.aborted) { result.cancelled = true; break; }
    // Never use the update-capable sync RPC for imports, even as a fallback.
    let response;
    try { response = await client.rpc('import_workout_graph', { p_workout: graph }).abortSignal(AbortSignal.timeout(30000)); }
    catch { result.uncertain++; result.remaining--; result.errors.push('Connection interrupted; the current workout may have committed. Retry the same preview safely.'); break; }
    if (response.error) {
      const unavailable = ['PGRST202','42883'].includes(response.error.code);
      if (!unavailable && !/^[0-9A-Z]{5}$/.test(response.error.code || '')) {
        result.uncertain++; result.remaining--; result.errors.push('No database acknowledgement was received. The workout may have committed; retry the same source safely.'); break;
      }
      result.errors.push(unavailable ? 'Safe import is not enabled on this server. An administrator must review and apply the insert-only RPC. No fallback writes were attempted.' : 'A workout was rejected. Existing history was not overwritten. Retry after resolving the error.');
      result.failed++; result.remaining--;
      if (unavailable || response.error.code === '42501') break;
    } else if (response.data === 'imported') { result.imported++; result.remaining--; }
    else if (response.data === 'skipped') { result.skipped++; result.remaining--; }
    else { result.uncertain++; result.remaining--; result.errors.push('Unexpected acknowledgement. Retry safely; do not assume the workout failed.'); break; }
    onProgress({ ...result });
  }
  if (result.imported > 0 && typeof window !== 'undefined') {
    window.dispatchEvent(new Event('wtp:sessions-changed'));
  }
  return result;
}
