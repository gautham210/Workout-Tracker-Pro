import { supabase } from '../lib/supabase';
import { calculateBodyMetrics } from '../lib/athleteMetrics';
import { addLocalDays, localDayStart, profileAge } from './analytics';
import { getPendingWorkouts } from './pendingSync';

const GRAPH = (warmup) =>
  `id,date,split_type,split_day,notes,duration_minutes,is_finished,session_exercises(id,order_index,notes,rest_seconds,exercises(id,name,muscle_group),sets(id,set_number,weight_kg,reps,rpe,rir,notes,completed${warmup ? ',is_warmup' : ''}))`;
let warmupColumn = true; // flips off once if the linked database predates is_warmup

const SESSION_CACHE_TTL_MS = 60_000;
const sessionCache = new Map();

export function invalidateSessionCache(userId) {
  if (!userId) sessionCache.clear();
  else sessionCache.delete(userId);
}

if (typeof window !== 'undefined') {
  window.addEventListener('wtp:sessions-changed', () => sessionCache.clear());
}

/** Normalizes a locally queued workout into the same shape used by History and Analytics. */
export function pendingToSession(item, index = 0) {
  const graph = item?.graph;
  if (!graph || typeof graph !== 'object') return null;
  const labels = item.labels && typeof item.labels === 'object' ? item.labels : {};
  const rows = Array.isArray(graph.exercises) ? graph.exercises : [];
  const date = Number.isFinite(Date.parse(graph.date))
    ? graph.date
    : Number.isFinite(Number(item.queuedAt))
      ? new Date(item.queuedAt).toISOString()
      : null;
  if (!date) return null;

  return {
    id: `pending-${graph.id || item.id || index}`,
    rawId: graph.id || item.id || null,
    pending: true,
    date,
    split_type: graph.split_type ?? null,
    split_day: graph.split_day ?? null,
    notes: graph.notes ?? null,
    duration_minutes: Number.isFinite(Number(graph.duration_minutes)) ? Number(graph.duration_minutes) : null,
    is_finished: true,
    session_exercises: rows.map((row, i) => {
      const label = labels[row?.exercise_id] || {};
      return {
        id: row?.id || `p${i}`,
        order_index: Number.isFinite(Number(row?.order_index)) ? Number(row.order_index) : i,
        notes: row?.notes ?? null,
        rest_seconds: row?.rest_seconds ?? null,
        exercises: { id: row?.exercise_id, name: label.name ?? null, muscle_group: label.muscle_group ?? null },
        sets: (Array.isArray(row?.sets) ? row.sets : []).map((set) => ({
          ...set,
          completed: set?.completed === true || set?.completed === 1,
          is_warmup: Boolean(set?.is_warmup),
        })),
      };
    }),
  };
}

export function mergePendingSessions(userId, remoteSessions = []) {
  const remoteIds = new Set(remoteSessions.map((s) => s?.id).filter(Boolean));
  const pending = getPendingWorkouts(userId)
    .map((item, index) => pendingToSession(item, index))
    .filter((item) => item && (!item.rawId || !remoteIds.has(item.rawId)));
  return [...pending, ...remoteSessions].sort((a, b) => Date.parse(b.date) - Date.parse(a.date));
}

/** One page of finished sessions, newest first. Throws on failure. */
export async function fetchSessionPage(userId, { from = 0, size = 50 } = {}) {
  const run = (warmup) =>
    supabase
      .from('workout_sessions')
      .select(GRAPH(warmup))
      .eq('user_id', userId)
      .eq('is_finished', true)
      .order('date', { ascending: false })
      .range(from, from + size - 1);
  let { data, error } = await run(warmupColumn);
  if (error && warmupColumn && /is_warmup/i.test(error.message || '')) {
    warmupColumn = false;
    ({ data, error } = await run(false));
  }
  if (error) throw error;
  return data || [];
}

/**
 * Full finished-session history (merged with unsynced local workouts), paginated in chunks
 * and cached briefly per user so switching tabs does not re-download up to 3,000 sessions.
 */
export async function fetchAllSessions(userId, { pageSize = 100, maxSessions = 3000, force = false } = {}) {
  const cached = !force ? sessionCache.get(userId) : null;
  if (cached && Date.now() - cached.at < SESSION_CACHE_TTL_MS) {
    return mergePendingSessions(userId, cached.rows);
  }
  try {
    const all = [];
    for (let from = 0; from < maxSessions; from += pageSize) {
      const page = await fetchSessionPage(userId, { from, size: pageSize });
      all.push(...page);
      if (page.length < pageSize) break;
    }
    sessionCache.set(userId, { at: Date.now(), rows: all });
    return mergePendingSessions(userId, all);
  } catch (error) {
    if (cached?.rows) return mergePendingSessions(userId, cached.rows);
    throw error;
  }
}

/** Light query: only the dates of finished sessions in the last `days` local days. */
export async function fetchTrainingDays(userId, days = 800, now = new Date()) {
  const since = addLocalDays(localDayStart(now), -days).toISOString();
  const rows = [];
  for (let from = 0; from < 5000; from += 1000) {
    const { data, error } = await supabase
      .from('workout_sessions')
      .select('id,date,is_finished')
      .eq('user_id', userId)
      .eq('is_finished', true)
      .gte('date', since)
      .order('date', { ascending: false })
      .range(from, from + 999);
    if (error) throw error;
    rows.push(...(data || []));
    if ((data || []).length < 1000) break;
  }
  const seen = new Set(rows.map((r) => r.id));
  const pendingDates = getPendingWorkouts(userId)
    .map((item) => ({ id: item?.graph?.id, date: item?.graph?.date, is_finished: true }))
    .filter((item) => item.id && item.date && !seen.has(item.id));
  return [...pendingDates, ...rows];
}

/**
 * One canonical athlete context for Home, Progress, Coach and Nutrition: the
 * profile row, latest real weight, saved targets and the metrics derived from
 * them. Never fabricates a value that is not stored.
 */
export async function loadAthleteContext(userId, fallbackProfile = null) {
  const hasProfile = fallbackProfile?.id === userId;
  const [profileRes, metricRes, weightRes, targetRes] = await Promise.all([
    hasProfile
      ? Promise.resolve({ data: fallbackProfile, error: null })
      : supabase.from('profiles').select('*').eq('id', userId).maybeSingle(),
    supabase
      .from('body_metrics_logs')
      .select('logged_at,weight_kg,waist_cm,neck_cm,hips_cm')
      .eq('user_id', userId)
      .order('logged_at', { ascending: false })
      .limit(8),
    supabase.from('bodyweight_logs').select('date,weight_kg').eq('user_id', userId).order('date', { ascending: false }).limit(1).maybeSingle(),
    supabase.from('nutrition_targets').select('calories,protein_g,carbs_g,fat_g,fiber_g,water_ml,source').eq('user_id', userId).maybeSingle(),
  ]);
  const profile = profileRes.data || fallbackProfile || null;
  const metricRows = !metricRes.error && Array.isArray(metricRes.data) ? metricRes.data : [];
  const metricWithWeight = metricRows.find((r) => Number(r?.weight_kg) > 0) || null;
  const latestMetric = metricRows[0] || null;
  const weightRow = weightRes.error ? null : weightRes.data;
  const newest = [
    metricWithWeight && { at: metricWithWeight.logged_at, kg: metricWithWeight.weight_kg },
    weightRow && { at: weightRow.date, kg: weightRow.weight_kg },
  ].filter(Boolean).sort((a, b) => Date.parse(b.at) - Date.parse(a.at))[0];
  const weightKg = newest && Number(newest.kg) > 0 ? Number(newest.kg) : null;
  const targets = targetRes.error ? null : targetRes.data || null;
  const age = profileAge(profile);
  const metrics = calculateBodyMetrics({
    weightKg,
    heightCm: profile?.height_cm,
    age,
    sex: profile?.sex || profile?.gender,
    waistCm: latestMetric?.waist_cm ?? metricWithWeight?.waist_cm,
    neckCm: latestMetric?.neck_cm ?? metricWithWeight?.neck_cm,
    hipsCm: latestMetric?.hips_cm ?? metricWithWeight?.hips_cm,
    activityLevel: profile?.activity_level,
    goal: profile?.training_goal,
  });
  return {
    profile,
    weightKg,
    weightAt: newest?.at || null,
    targets,
    metrics,
    age,
    errors: [profileRes.error, targetRes.error].filter(Boolean),
  };
}
