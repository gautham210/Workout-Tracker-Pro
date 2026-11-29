// Finished workouts that could not reach the server (offline) wait here until a
// retry succeeds. Pure helpers: storage and the sender are injected for tests.

export const pendingKey = (userId) => `wtp_pending_sync_v1_${userId}`;

const defaultStorage = () => { try { return globalThis.localStorage || null; } catch { return null; } };

function readQueue(userId, storage) {
  const entries = JSON.parse(storage.getItem(pendingKey(userId)) || '[]');
  if (!Array.isArray(entries) || entries.some((entry) => !entry?.graph?.id)) {
    throw new Error('Invalid pending workout queue');
  }
  return entries;
}

const sameVersion = (a, b) => a.graph.id === b.graph.id &&
  a.queuedAt === b.queuedAt && JSON.stringify(a.graph) === JSON.stringify(b.graph);

export function getPendingWorkouts(userId, storage = defaultStorage()) {
  if (!userId || !storage) return [];
  try {
    const parsed = JSON.parse(storage.getItem(pendingKey(userId)) || '[]');
    return Array.isArray(parsed) ? parsed.filter((entry) => entry?.graph?.id) : [];
  } catch { return []; }
}

function save(userId, entries, storage) {
  try {
    if (entries.length) storage.setItem(pendingKey(userId), JSON.stringify(entries));
    else storage.removeItem(pendingKey(userId));
    return true;
  } catch { return false; }
}

/**
 * Idempotent per graph id; returns false when storage refused the write.
 *
 * `labels` is an optional `{ [exercise_id]: { name, muscle_group } }` map captured at enqueue
 * time. `exercises.id` is a server-generated uuid, so a queued graph cannot be named later
 * without a network call -- and queued work exists precisely when the device is offline.
 * Labels live on the queue entry only; `flushPendingWorkouts` sends `entry.graph` and nothing
 * else, so the sync payload is byte-identical to an unlabelled one.
 */
export function enqueuePendingWorkout(userId, graph, { storage = defaultStorage(), now = Date.now(), error = null, labels = null } = {}) {
  if (!userId || !storage || !graph?.id) return false;
  let rest;
  // Do not overwrite recoverable data when a queue cannot be decoded.
  try { rest = readQueue(userId, storage).filter((entry) => entry.graph.id !== graph.id); }
  catch { return false; }
  const entry = { id: graph.id, queuedAt: now, attempts: 0, lastError: error, graph };
  if (labels && typeof labels === 'object') entry.labels = labels;
  return save(userId, [...rest, entry], storage);
}

export function removePendingWorkout(userId, graphId, storage = defaultStorage()) {
  if (!userId || !storage) return;
  save(userId, getPendingWorkouts(userId, storage).filter((entry) => entry.graph.id !== graphId), storage);
}

export function isNetworkError(error, online = globalThis.navigator?.onLine) {
  if (online === false) return true;
  if (error?.timedOut === true) return true;
  const message = String(error?.message || error || '');
  return /failed to fetch|networkerror|network request failed|load failed|fetch failed|offline|timed out|timeout/i.test(message);
}

function isAuthFailure(error) {
  const code = String(error?.code || '');
  const status = Number(error?.status);
  const message = String(error?.message || '');
  return status === 401 || code === '42501' || code === 'PGRST301' || /jwt|expired|unauthorized|authentication required/i.test(message);
}

function readQueueTolerant(userId, storage) {
  const raw = JSON.parse(storage.getItem(pendingKey(userId)) || '[]');
  if (!Array.isArray(raw)) throw new Error('Invalid pending workout queue');
  return raw;
}

/**
 * Sends queued workouts oldest first. `send(graph)` resolves `{ error }`. A network error stops the
 * run (still offline); any other error keeps that entry, records it, and continues.
 */
const activeFlushes = new WeakMap();

export function flushPendingWorkouts(userId, send, { storage = defaultStorage(), online } = {}) {
  if (!userId || !storage) return Promise.resolve({ synced: [], remaining: [] });
  let runs = activeFlushes.get(storage);
  if (!runs) { runs = new Map(); activeFlushes.set(storage, runs); }
  if (runs.has(userId)) return runs.get(userId);
  const run = flushQueue(userId, send, storage, online).finally(() => {
    runs.delete(userId);
  });
  runs.set(userId, run);
  return run;
}

async function flushQueue(userId, send, storage, online) {
  const entries = getPendingWorkouts(userId, storage).sort((a, b) => a.queuedAt - b.queuedAt);
  const synced = [];
  for (const entry of entries) {
    let outcome;
    try { outcome = await send(entry.graph); } catch (error) { outcome = { error }; }
    let latest;
    try { latest = readQueueTolerant(userId, storage); } catch { break; }
    if (!outcome?.error) {
      // The user may have edited this workout while the request was in flight.
      // Only acknowledge the version actually sent, and only after durable cleanup.
      const matches = latest.some((item) => item?.graph?.id && sameVersion(item, entry));
      if (matches && save(userId, latest.filter((item) => !(item?.graph?.id && sameVersion(item, entry))), storage)) {
        synced.push(entry.graph.id);
      }
      continue;
    }
    const current = latest.map((item) => item?.graph?.id && sameVersion(item, entry) ? { ...item, attempts: item.attempts + 1, lastError: String(outcome.error.message || outcome.error).slice(0, 200) } : item);
    save(userId, current, storage);
    if (isNetworkError(outcome.error, online) || isAuthFailure(outcome.error)) break;
  }
  return { synced, remaining: getPendingWorkouts(userId, storage) };
}
