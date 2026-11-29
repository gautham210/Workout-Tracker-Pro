import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readCsv, importDate, parseWorkoutCsv, mapImportGraphs } from '../shared/workoutCsvImport.js';
import { previewImport, commitImport } from '../src/product/importWorkouts.js';
import { toCsv } from '../shared/dataExport.js';

const strong = readFileSync(new URL('./fixtures/import/strong-synthetic.csv', import.meta.url), 'utf8');
const hevy = readFileSync(new URL('./fixtures/import/hevy-synthetic.csv', import.meta.url), 'utf8');
const options = { offsetMinutes: 330, strongUnit: 'kg', unknownSetType: 'working' };
const catalog = [{ id: 'bench', name: 'Bench Press' }];
const mappings = { 'Bench Press': 'bench' };
const user = '00000000-0000-4000-8000-000000000001';

test('verified Strong and Hevy headers map synthetic strength sessions without fabricated data', async () => {
  const s = parseWorkoutCsv(strong, options); const h = parseWorkoutCsv(hevy, options);
  assert.equal(s.workouts.length, 2); assert.equal(h.workouts.length, 1);
  assert.equal(s.workouts[0].date, '2026-01-05T11:30:00.000Z');
  assert.equal(s.workouts[0].exercises[0].sets[0].weight_kg, 0);
  assert.equal(s.workouts[0].exercises[0].sets[0].rir, null);
  assert.match(s.workouts[0].exercises[0].sets[0].notes, /தமிழ், café/);
  assert.equal(h.workouts[0].exercises[0].sets[0].is_warmup, true);
  const graphs = await mapImportGraphs(s, mappings, catalog, user);
  assert.equal(graphs[0].exercises[0].sets[1].set_number, 2);
  assert.equal(graphs[0].is_finished, true); assert.equal(graphs[0].duration_minutes, 45);
  assert.equal(graphs[0].user_id, undefined);
});

test('CSV handles quoted line breaks, quotes, Unicode and bounded malformed input', () => {
  assert.deepEqual(readCsv('a,b\r\n"a,b","hi ""there""\nதமிழ்"').rows, [['a,b','hi "there"\nதமிழ்']]);
  for (const text of ['', 'a,b\n"broken,2', 'a,a\n1,2', 'a,b\nx"y,2', 'a,b\n"x"oops,2', 'a,b\n\0,2', 'a,b\n' + 'x'.repeat(8001)]) assert.throws(() => readCsv(text));
  assert.throws(() => readCsv('a,b\n' + '1,2\n'.repeat(20001)), /20,000/);
  assert.throws(() => readCsv('x'.repeat(5 * 1024 * 1024 + 1)), /5 MB/);
});

test('strict dates reject impossible and ambiguous values; timezone is explicit', () => {
  for (const date of ['2026-02-30 12:00:00', '03/04/2026', '2026-13-01 12:00', '2026-01-01 24:00', '5 Foo 2026, 12:00']) assert.throws(() => importDate(date, 0));
  assert.throws(() => importDate('2026-01-01 12:00', undefined));
  assert.equal(importDate('2024-02-29 12:00', -300), '2024-02-29T17:00:00.000Z');
});

test('missing values block the entire workout, zero is preserved, unknown columns fail closed', () => {
  const missing = parseWorkoutCsv(strong.replace(',0,10,', ',,10,'), options);
  assert.equal(missing.blockedWorkouts, 1); assert.equal(missing.workouts.length, 1);
  assert.match(missing.errors[0].message, /missing/);
  assert.throws(() => parseWorkoutCsv(strong.replace('RPE\n', 'Unknown\n'), options), /Unsupported columns/);
  assert.throws(() => parseWorkoutCsv(strong, { offsetMinutes: 0 }), /weight units/);
  assert.throws(() => parseWorkoutCsv(strong, { offsetMinutes: 0, strongUnit: 'kg' }), /set type/);
  assert.equal(parseWorkoutCsv(strong.replace(',0,0,"Unicode', ',1,0,"Unicode'), options).blockedWorkouts, 1);
});

test('pounds, fractional RPE, failure/superset metadata and modern semicolon Strong', () => {
  const h = parseWorkoutCsv(hevy.replace('weight_kg', 'weight_lbs').replace(',60,8,,,8', ',100,8,,,8.5').replace(',normal,', ',failure,'), options);
  const set = h.workouts[0].exercises[0].sets[1];
  assert.equal(set.weight_kg, 45.359237); assert.equal(set.rpe, null); assert.match(set.notes, /Source RPE: 8.5/); assert.match(set.notes, /failure/);
  const modern = '"Workout #";"Date";"Workout Name";"Duration (sec)";"Exercise Name";"Set Order";"Weight (kg)";"Reps";"RPE";"Distance (meters)";"Seconds";"Notes";"Workout Notes"\n"1";"2026-01-01 12:00:00";"Test";"1800";"Bench Press";"1";"60";"8";"";"";"";"";""\n"1";"2026-01-01 12:00:00";"Test";"1800";"Bench Press";"Rest Timer";"";"";"";"";"120";"";""';
  const s = parseWorkoutCsv(modern, options);
  assert.equal(s.errors.length, 0); assert.equal(s.workouts[0].exercises[0].sets.length, 1);
  assert.ok(s.warnings.some(w => w.includes('rest timer')));
});

test('identities are deterministic, account-scoped, mapping-independent, distinct within a day', async () => {
  const parsed = parseWorkoutCsv(strong, options);
  const a = await mapImportGraphs(parsed, mappings, catalog, user);
  assert.deepEqual(a, await mapImportGraphs(parsed, mappings, catalog, user));
  const b = await mapImportGraphs(parsed, mappings, catalog, 'other'); assert.notEqual(a[0].id, b[0].id);
  const sameDay = parseWorkoutCsv(strong.replace('2026-01-06 17:00:00', '2026-01-05 18:00:00'), options);
  const distinct = await mapImportGraphs(sameDay, mappings, catalog, user); assert.notEqual(distinct[0].id, distinct[1].id);
  await assert.rejects(() => mapImportGraphs(parsed, {}, catalog, user), /Map/);
  const remapped = await mapImportGraphs(parsed, { 'Bench Press': 'other' }, [{ id: 'other' }], user);
  assert.equal(a[0].id, remapped[0].id);
  const repeated = parseWorkoutCsv(strong + strong.split('\n').slice(1).join('\n'), options);
  assert.ok(repeated.errors.some(e => /Repeated set order/.test(e.message)));
});

function clientFixture() {
  const rows = new Map(); const calls = []; let account = user;
  return { rows, calls, switchUser: id => { account = id; },
    auth: { getUser: async () => ({ data: { user: { id: account } } }) },
    from() { let ids; const q = { select: () => q, eq: (key, id) => { assert.equal(key, 'user_id'); assert.equal(id, user); return q; }, in: (_key, values) => { ids = values; return q; }, abortSignal: () => q, then: resolve => resolve({ data: ids.filter(id => rows.has(id)).map(id => ({ id, user_id: user })) }) }; return q; },
    rpc(name, { p_workout }) { assert.equal(name, 'import_workout_graph'); calls.push(p_workout); return { abortSignal: async () => { const exists = rows.has(p_workout.id); if (!exists) rows.set(p_workout.id, structuredClone(p_workout)); return { data: exists ? 'skipped' : 'imported' }; } }; },
  };
}
test('preview is read-only, confirmation required, retries skip and preserve existing history', async () => {
  const client = clientFixture(); client.rows.set('unrelated', { notes: 'preserve' });
  const preview = await previewImport(client, user, parseWorkoutCsv(strong, options), mappings, catalog);
  assert.equal(client.calls.length, 0);
  await assert.rejects(() => commitImport(client, user, preview), /confirm/);
  let result = await commitImport(client, user, preview, { confirmed: true }); assert.equal(result.imported, 2);
  client.rows.get(preview.graphs[0].id).notes = 'Edited after import';
  result = await commitImport(client, user, preview, { confirmed: true }); assert.equal(result.skipped, 2);
  assert.equal(client.rows.get(preview.graphs[0].id).notes, 'Edited after import'); assert.equal(client.rows.get('unrelated').notes, 'preserve');
  const next = await previewImport(client, user, parseWorkoutCsv(strong, options), mappings, catalog); assert.equal(next.existing.length, 2);
  preview.graphs[0].date = 'changed'; await assert.rejects(() => commitImport(client, user, preview, { confirmed: true }), /unchanged/);
});

test('cancellation, account switches, partial failure and missing RPC never fall back to upsert', async () => {
  const client = clientFixture(); const preview = await previewImport(client, user, parseWorkoutCsv(strong, options), mappings, catalog);
  const controller = new AbortController(); controller.abort();
  assert.equal((await commitImport(client, user, preview, { confirmed: true, signal: controller.signal })).cancelled, true); assert.equal(client.calls.length, 0);
  client.switchUser('b'); const switched = await commitImport(client, user, preview, { confirmed: true }); assert.equal(switched.remaining, 2); assert.equal(client.calls.length, 0);
  client.switchUser(user); client.rpc = () => ({ abortSignal: async () => ({ error: { code: 'PGRST202' } }) });
  const missing = await commitImport(client, user, preview, { confirmed: true }); assert.match(missing.errors[0], /not enabled/); assert.equal(missing.failed, 1); assert.equal(missing.remaining, 1);
  client.rpc = () => ({ abortSignal: async () => { throw new Error('timeout'); } });
  const uncertain = await commitImport(client, user, preview, { confirmed: true }); assert.equal(uncertain.uncertain, 1); assert.equal(uncertain.imported, 0);
});

test('WTP CSV export is not misleadingly accepted as a competitor workout import', () => {
  assert.throws(() => parseWorkoutCsv(toCsv(['id','date','split_day'], [{ id:'x', date:'2026-01-01', split_day:'Upper' }]), options), /Unsupported format/);
});

test('handles classic Mac CR-only line endings and Strong W/D/F set order markers', () => {
  const csv = [
    'Date,Workout Name,Exercise Name,Set Order,Weight,Reps,Notes',
    '2026-03-04 08:00:00,Push Day,Bench Press (Barbell),W,40,10,Warmup feeler',
    '2026-03-04 08:00:00,Push Day,Bench Press (Barbell),1,80,8,',
    '2026-03-04 08:00:00,Push Day,Bench Press (Barbell),D,60,10,Drop',
    '2026-03-04 08:00:00,Push Day,Bench Press (Barbell),F,60,6,Failure',
  ].join('\r');
  const parsed = parseWorkoutCsv(csv, options);
  assert.equal(parsed.source, 'Strong legacy');
  assert.equal(parsed.workouts.length, 1);
  assert.equal(parsed.workouts[0].exercises[0].sets.length, 4);
  assert.equal(parsed.workouts[0].exercises[0].sets[0].is_warmup, true);
  assert.equal(parsed.workouts[0].exercises[0].sets[2].notes, 'Drop\nSource set type: dropset');
  assert.equal(parsed.workouts[0].exercises[0].sets[3].notes, 'Failure\nSource set type: failure');
});

test('caps imported set note with metadata suffix to 500 characters', () => {
  const longNote = 'x'.repeat(500);
  const csv = [
    'title,start_time,end_time,exercise_title,set_index,set_type,weight_kg,reps,rpe,exercise_notes',
    `Push Day,2026-03-04 08:00:00,2026-03-04 08:45:00,Bench Press,0,normal,80,8,8.5,"${longNote}"`,
  ].join('\n');
  const parsed = parseWorkoutCsv(csv, options);
  assert.equal(parsed.workouts.length, 1);
  const note = parsed.workouts[0].exercises[0].sets[0].notes;
  assert.ok(note.length <= 500, `Expected <= 500 chars, got ${note.length}`);
  assert.match(note, /Source set type: normal/);
  assert.match(note, /Source RPE: 8\.5/);
  assert.ok(parsed.warnings.some((w) => /truncated/i.test(w)), 'expected truncation warning for oversized set note');
});

test('supports Strong 6.2 Imperial (Weight (lbs), Distance (miles)) and Hevy empty bodyweight cells', () => {
  const strongLbs = [
    '"Workout #";"Date";"Workout Name";"Duration (sec)";"Exercise Name";"Set Order";"Weight (lbs)";"Reps";"RPE";"Distance (miles)";"Seconds";"Notes";"Workout Notes"',
    '"1";"2026-03-04 12:00:00";"Push";"1800";"Bench Press";"1";"100";"8";"";"0";"";"";""',
  ].join('\n');
  const parsedStrong = parseWorkoutCsv(strongLbs, { offsetMinutes: 0, unknownSetType: 'working' });
  assert.equal(parsedStrong.errors.length, 0);
  assert.equal(parsedStrong.unit, 'lb');
  assert.equal(parsedStrong.workouts[0].exercises[0].sets[0].weight_kg, 45.359237);

  const hevyBodyweight = [
    'title,start_time,end_time,exercise_title,set_index,set_type,weight_kg,reps,distance_km,duration_seconds,rpe,exercise_notes',
    'Pull,2026-03-04 12:00:00,2026-03-04 12:45:00,Pull Up,0,normal,,10,,,,""',
  ].join('\n');
  const parsedHevy = parseWorkoutCsv(hevyBodyweight, { offsetMinutes: 0 });
  assert.equal(parsedHevy.errors.length, 0);
  assert.equal(parsedHevy.workouts[0].exercises[0].sets[0].weight_kg, 0);
  assert.equal(parsedHevy.workouts[0].exercises[0].sets[0].reps, 10);
});
