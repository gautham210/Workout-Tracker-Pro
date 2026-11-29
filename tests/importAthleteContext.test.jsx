import { expect, it, vi } from 'vitest';
import { parseWorkoutCsv } from '../shared/workoutCsvImport.js';
import { loadAthleteContext } from '../api/_athlete-context.js';
const fixture = vi.hoisted(() => ({ sessions: [], filters: [] }));
vi.mock('../api/_auth.js', () => ({ authenticatedDatabaseClient: () => ({ from: name => {
  const q = { select: () => q, maybeSingle: () => q, order: () => q, limit: () => q,
    eq: (key, value) => { fixture.filters.push([name, key, value]); return q; },
    then: resolve => resolve({ data: name === 'workout_sessions' ? fixture.sessions : null }),
  }; return q;
} }) }));
it('completed imported sets reach the existing Coach context without inventing missing RPE/RIR', async () => {
  const parsed = parseWorkoutCsv('title,start_time,end_time,exercise_title,set_index,set_type,weight_kg,reps\nImported,2026-01-01 12:00,2026-01-01 12:30,Bench Press,0,normal,60,8', { offsetMinutes: 0 });
  const w = parsed.workouts[0];
  fixture.sessions = [{ date: w.date, split_day: w.name, duration_minutes: w.minutes, session_exercises: w.exercises.map(e => ({ exercise_id: 'bench', exercises: { name: e.name, muscle_group: 'Chest' }, sets: e.sets })) }];
  const context = await loadAthleteContext({ headers: { authorization: 'Bearer test-fixture' } });
  expect(fixture.filters).toContainEqual(['workout_sessions', 'is_finished', true]);
  expect(context.training.sessionCount).toBe(1);
  expect(context.training.recentSessions[0].exercises[0].sets[0]).toEqual({ weightKg: 60, reps: 8, rpe: null, rir: null });
  expect(context.body.currentWeightKg).toBeNull();
});
