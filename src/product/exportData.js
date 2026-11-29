import { zipSync, strToU8 } from 'fflate';
import { assertExportOwner, collectExport, exportFiles } from '../../shared/dataExport.js';
import { draftKey, parseDraft } from './workoutDraft.js';
import { pendingKey } from './pendingSync.js';

export function localExportFiles(userId, storage) {
  const pending = JSON.parse(storage.getItem(pendingKey(userId)) || '[]');
  if (!Array.isArray(pending) || pending.some((entry) => !entry?.graph?.id || !Array.isArray(entry.graph.exercises) || (entry.graph.user_id != null && entry.graph.user_id !== userId))) {
    throw new Error('The local workout queue could not be read. Nothing was changed.');
  }
  const rawDraft = storage.getItem(draftKey(userId));
  const draft = rawDraft ? parseDraft(rawDraft, userId) : null;
  if (rawDraft && !draft) throw new Error('The local draft could not be read. Nothing was changed.');
  const workouts = [];
  const exercises = [];
  const sets = [];
  const append = (graph, source, labels = {}) => {
    workouts.push({ id: graph.id, source, date: graph.date, title: graph.title ?? graph.split_day,
      notes: graph.notes, duration_minutes: graph.duration_minutes, is_finished: graph.is_finished });
    for (const [index, exercise] of graph.exercises.entries()) {
      exercises.push({ workout_id: graph.id, source, id: exercise.id,
        exercise_id: exercise.exercise_id, name: labels[exercise.exercise_id]?.name ?? exercise.name,
        order_index: exercise.order_index ?? index, notes: exercise.notes, rest_seconds: exercise.rest_seconds });
      for (const [setIndex, set] of (exercise.sets || []).entries()) {
        sets.push({ workout_id: graph.id, source, exercise_id: exercise.exercise_id,
          exercise_name: labels[exercise.exercise_id]?.name ?? exercise.name,
          exercise_order: exercise.order_index ?? index, exercise_notes: exercise.notes,
          rest_seconds: exercise.rest_seconds, set_id: set.id, set_number: set.set_number ?? setIndex + 1,
          weight_kg: set.weight_kg === '' ? null : set.weight_kg, reps: set.reps === '' ? null : set.reps,
          rpe: set.rpe === '' ? null : set.rpe, rir: set.rir === '' ? null : set.rir,
          completed: set.completed, is_warmup: set.is_warmup, notes: set.notes });
      }
    }
  };
  for (const entry of pending) append(entry.graph, 'pending_sync', entry.labels);
  if (draft) append({
    id: draft.graphId || 'unsaved-draft', title: draft.title, notes: draft.planNotes,
    date: draft.startedAt ? new Date(draft.startedAt).toISOString() : null, is_finished: false,
    exercises: draft.sessionExercises.map((item, index) => ({ exercise_id: item.exercise.id,
      name: item.exercise.name, order_index: index, notes: item.notes, rest_seconds: item.plannedRestSeconds, sets: item.sets })),
  }, 'browser_draft');
  return {
    'local_workouts.csv': { columns: ['id', 'source', 'date', 'title', 'notes', 'duration_minutes', 'is_finished'], rows: workouts },
    'local_exercises.csv': { columns: ['workout_id', 'source', 'id', 'exercise_id', 'name', 'order_index', 'notes', 'rest_seconds'], rows: exercises },
    'local_sets.csv': { columns: ['workout_id', 'source', 'exercise_id', 'exercise_name', 'exercise_order', 'exercise_notes', 'rest_seconds', 'set_id', 'set_number', 'weight_kg', 'reps', 'rpe', 'rir', 'completed', 'is_warmup', 'notes'], rows: sets },
  };
}

export async function prepareExport(client, userId, { storage = globalThis.localStorage, signal, onProgress } = {}) {
  const startedAt = new Date().toISOString();
  await assertExportOwner(client, userId, true);
  const localFiles = localExportFiles(userId, storage);
  const tables = await collectExport(client, userId, { signal, onProgress });
  const files = exportFiles(tables, { startedAt, localFiles });
  const encoded = {};
  let bytes = 0;
  for (const [name, text] of Object.entries(files)) {
    signal?.throwIfAborted();
    encoded[name] = strToU8(text);
    bytes += encoded[name].length;
    if (bytes > 50 * 1024 * 1024) throw new Error('Export exceeds the 50 MB browser safety limit. No partial file was created.');
  }
  // Stored ZIP avoids CPU-heavy compression and remains readable by standard unzip tools.
  const archive = zipSync(encoded, { level: 0 });
  await assertExportOwner(client, userId);
  signal?.throwIfAborted();
  return archive;
}
