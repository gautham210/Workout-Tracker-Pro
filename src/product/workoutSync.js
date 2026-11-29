import { supabase } from '../lib/supabase';
import { invalidateSessionCache } from './analyticsData';
import { flushPendingWorkouts } from './pendingSync';

/** Sends one finished workout graph. Resolves `{ error }`; a timeout resolves a retryable error. */
export async function sendWorkoutGraph(graph, timeoutMs = 20_000) {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const { error } = await supabase.rpc('sync_workout_graph', { p_workout: graph }).abortSignal(controller.signal);
    if (!error) {
      invalidateSessionCache();
      if (typeof window !== 'undefined') window.dispatchEvent(new Event('wtp:sessions-changed'));
    }
    return { error: error || null };
  } catch (error) {
    if (controller.signal.aborted) {
      return {
        error: Object.assign(new Error('Saving timed out. Your workout is still here, so you can retry safely.'), { timedOut: true }),
      };
    }
    return { error };
  } finally {
    window.clearTimeout(timer);
  }
}

/** Call on app load and on the `online` event. Safe to call repeatedly. */
export async function syncPendingWorkouts(userId) {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return { synced: [], remaining: [] };
  const result = await flushPendingWorkouts(userId, sendWorkoutGraph);
  if (result?.synced?.length) {
    invalidateSessionCache(userId);
    if (typeof window !== 'undefined') window.dispatchEvent(new Event('wtp:sessions-changed'));
  }
  return result;
}
