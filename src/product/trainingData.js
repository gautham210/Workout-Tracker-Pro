import { supabase } from '../lib/supabase';
import { normalizeExerciseName } from '../../shared/exerciseCatalog';
import { enrichExercises } from './exerciseMetadata';

export { computeStreak, localDayKey, sessionVolume } from './analytics';

export const kg = (value) => new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 }).format(Number(value) || 0);

const CATALOG_LIMIT = 500;
const CATALOG_CACHE_KEY = 'wtp_exercise_catalog_v1';
const CATALOG_TTL_MS = 10 * 60 * 1000;
const FULL_COLUMNS = 'id,name,muscle_group,description,aliases,equipment,movement_pattern,difficulty,primary_muscles,secondary_muscles,instructions,form_cues,common_mistakes,safety_notes,visual_key';
const LEGACY_COLUMNS = 'id,name,muscle_group,description';

let memoryCatalog = null;
let memoryCatalogAt = 0;

function readCachedCatalog() {
  if (memoryCatalog && Date.now() - memoryCatalogAt < CATALOG_TTL_MS) return memoryCatalog;
  if (typeof localStorage === 'undefined') return memoryCatalog;
  try {
    const raw = localStorage.getItem(CATALOG_CACHE_KEY);
    if (!raw) return memoryCatalog;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed?.rows) && parsed.rows.length) {
      memoryCatalog = enrichExercises(parsed.rows);
      memoryCatalogAt = Number(parsed.at) || 0;
      return memoryCatalog;
    }
  } catch { /* ignore corrupt cache */ }
  return null;
}

function writeCachedCatalog(rows) {
  memoryCatalog = rows;
  memoryCatalogAt = Date.now();
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(CATALOG_CACHE_KEY, JSON.stringify({ at: memoryCatalogAt, rows }));
  } catch { /* quota */ }
}

export function clearExerciseCatalogCache() {
  memoryCatalog = null;
  memoryCatalogAt = 0;
}

export function filterExerciseCatalog(rows, query = '') {
  const needle = normalizeExerciseName(query);
  if (!needle) return rows;
  return rows.filter((row) => {
    const fields = [
      row.name,
      row.muscle_group,
      ...(Array.isArray(row.aliases) ? row.aliases : []),
      ...(Array.isArray(row.primary_muscles) ? row.primary_muscles : []),
      ...(Array.isArray(row.equipment) ? row.equipment : []),
    ];
    return fields.some((field) => normalizeExerciseName(field).includes(needle));
  });
}

/**
 * Loads up to 500 catalogue rows (the whole shared catalogue) with memory + localStorage
 * offline fallback. Searches filter locally across names, aliases, muscles, and equipment
 * so alias queries like "rdl" or "ohp" resolve immediately and offline.
 */
export async function getExerciseCatalog(query = '', { signal, limit = CATALOG_LIMIT, force = false } = {}) {
  const cached = !force ? readCachedCatalog() : null;
  if (cached && (!force && (Date.now() - memoryCatalogAt < CATALOG_TTL_MS || globalThis.navigator?.onLine === false))) {
    return filterExerciseCatalog(cached.slice(0, limit), query);
  }
  const run = (columns) => {
    let request = supabase.from('exercises').select(columns).order('name').limit(limit);
    if (signal) request = request.abortSignal(signal);
    return request;
  };
  let lastError = null;
  for (const columns of [`slug,${FULL_COLUMNS}`, FULL_COLUMNS, LEGACY_COLUMNS]) {
    try {
      const { data, error } = await run(columns);
      if (!error) {
        const enriched = enrichExercises(data || []);
        writeCachedCatalog(enriched);
        return filterExerciseCatalog(enriched, query);
      }
      lastError = error;
      if (signal?.aborted) break;
    } catch (err) {
      lastError = err;
      if (signal?.aborted) break;
    }
  }
  const stale = readCachedCatalog();
  if (stale && !signal?.aborted) return filterExerciseCatalog(stale.slice(0, limit), query);
  throw lastError;
}
