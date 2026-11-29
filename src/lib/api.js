import { supabase } from './supabase';

// Worst case for one serverless AI request is two bounded provider attempts (12s each) plus
// auth, quota and context round-trips, so ~25s, and the Vercel function budget is 30s. The
// client must outlive the SERVER, not the provider: aborting earlier shows the user a failure
// while the provider is still working and still being billed.
export const API_TIMEOUT_MS = 45_000;

export async function getFreshAccessToken({ forceRefresh = false } = {}) {
  const { data, error } = await supabase.auth.getSession();
  let session = !error ? data?.session : null;
  const expiringSoon = !session?.access_token
    || (session.expires_at != null && Number(session.expires_at) * 1000 < Date.now() + 10_000);
  if ((forceRefresh || expiringSoon) && typeof supabase.auth.refreshSession === 'function') {
    const refreshed = await supabase.auth.refreshSession().catch(() => null);
    if (refreshed && !refreshed.error && refreshed.data?.session?.access_token) {
      session = refreshed.data.session;
    }
  }
  if (!session?.access_token) throw new Error('Your session has expired. Please sign in again.');
  return session.access_token;
}

export async function authenticatedApiPost(path, payload, { signal, timeoutMs = API_TIMEOUT_MS } = {}) {
  const send = async (token) => {
    const timeout = AbortSignal.timeout(timeoutMs);
    return fetch(path, {
      method: 'POST',
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(payload),
    });
  };
  let token = await getFreshAccessToken();
  let response = await send(token);
  if (response.status === 401 && typeof supabase.auth.refreshSession === 'function') {
    const refreshed = await supabase.auth.refreshSession().catch(() => null);
    const nextToken = !refreshed?.error ? refreshed?.data?.session?.access_token : null;
    if (nextToken && nextToken !== token) {
      token = nextToken;
      response = await send(token);
    }
  }
  const json = await response.json().catch(() => ({}));
  if (!response.ok) {
    const err = new Error(typeof json.error === 'string' ? json.error : `Server error (${response.status})`);
    err.status = response.status;
    if (typeof json.code === 'string') err.code = json.code;
    throw err;
  }
  return json;
}

/**
 * Removes per-user local caches. Explicit sign-out removes the draft key as well;
 * involuntary session-expiry cleanup can pass `{ keepDraft: true }` so active sets
 * are not silently lost. Unsynced finished workouts (`wtp_pending_sync_*`) are always kept.
 */
export function clearUserLocalCaches(userId, { keepDraft = false } = {}) {
  if (!userId || typeof localStorage === 'undefined') return;
  const known = [
    `wtp_profile_${userId}`,
    ...(keepDraft ? [] : [`wtp_workout_draft_v2_${userId}`]),
    `wtp_coach_v1_${userId}`,
    `wtp_nutritionist_v1_${userId}`,
    `wtp_coach_chat_history_${userId}`,
    `wtp_coach_chat_cache_${userId}`,
    `wtp_nutrition_journal_${userId}`,
  ];
  try {
    const swept = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      // Unsynced finished workouts are user data, not cache: keep them across sign-out.
      if (
        key &&
        key.startsWith('wtp_') &&
        key.includes(userId) &&
        !key.startsWith('wtp_pending_sync_') &&
        !(keepDraft && key === `wtp_workout_draft_v2_${userId}`)
      ) {
        swept.push(key);
      }
    }
    for (const key of new Set([...known, ...swept])) localStorage.removeItem(key);
  } catch { /* storage unavailable */ }
}
