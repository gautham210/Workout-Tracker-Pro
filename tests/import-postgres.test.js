import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { parseWorkoutCsv, mapImportGraphs } from '../shared/workoutCsvImport.js';
import { sessionVolume } from '../src/product/analytics.js';
import { exportFiles, EXPORT_TABLES } from '../shared/dataExport.js';

test('isolated PostgreSQL: insert-only import, rollback, ownership, analytics, export and retry', async () => {
  const db = new PGlite();
  try {
    await db.exec(`create schema auth; create table auth.users(id uuid primary key);
      create role anon; create role authenticated;
      create function auth.uid() returns uuid language sql as $$ select nullif(current_setting('request.jwt.claim.sub', true),'')::uuid $$;`);
    const canonical = readFileSync(new URL('../supabase/migrations/20260920000000_canonical_schema_and_sync.sql', import.meta.url), 'utf8');
    // Execute actual repository DDL, not an approximation of workout tables.
    await db.exec(canonical.slice(canonical.indexOf('create table if not exists public.profiles'), canonical.indexOf('-- Upgrade')));
    await db.exec(`alter table public.session_exercises add column notes text, add column rest_seconds integer;
      alter table public.sets add column is_warmup boolean not null default false, add column notes text;
      insert into auth.users values ('00000000-0000-4000-8000-000000000001'),('00000000-0000-4000-8000-000000000002');
      insert into public.exercises(id,name) values('bench','Bench Press');`);
    const migration = readFileSync(new URL('../supabase/migrations/20260922000000_catalog_slugs_and_metrics_integrity.sql', import.meta.url), 'utf8');
    await db.exec(migration.slice(migration.indexOf('create or replace function public.sync_workout_graph('), migration.indexOf('create or replace function public.sync_workout_graphs(')));
    await db.exec(readFileSync(new URL('../supabase/proposed/20261022000000_insert_only_workout_import.sql', import.meta.url), 'utf8'));
    const user = '00000000-0000-4000-8000-000000000001';
    const source = readFileSync(new URL('./fixtures/import/strong-synthetic.csv', import.meta.url), 'utf8');
    const parsed = parseWorkoutCsv(source, { offsetMinutes: 0, strongUnit: 'kg', unknownSetType: 'working' });
    const graphs = await mapImportGraphs(parsed, { 'Bench Press': 'bench' }, [{ id: 'bench' }], user);
    await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub','${user}',false);`);
    const run = graph => db.query('select public.import_workout_graph($1::jsonb) as result', [JSON.stringify(graph)]);
    // Keep UUID acceptance aligned with the canonical sync RPC, which accepts
    // case-insensitive UUID text even though the importer emits lowercase IDs.
    const firstGraph = structuredClone(graphs[0]); firstGraph.id = firstGraph.id.toUpperCase();
    assert.equal((await run(firstGraph)).rows[0].result, 'imported');
    const changed = structuredClone(firstGraph); changed.exercises[0].sets[0].weight_kg = 999;
    assert.equal((await run(changed)).rows[0].result, 'skipped');
    // A unique parent reservation is the authoritative duplicate gate.  Two
    // requests for the exact same import ID must never produce two graphs or
    // mutate the first graph; one request imports and the other observes skip.
    const concurrent = await Promise.all([run(graphs[1]), run(graphs[1])]);
    assert.deepEqual(concurrent.map(result => result.rows[0].result).sort(), ['imported', 'skipped']);
    const broken = structuredClone(graphs[1]);
    broken.id = '10000000-0000-4000-8000-000000000003';
    broken.exercises[0].id = '10000000-0000-4000-8000-000000000004';
    broken.exercises[0].sets[0].id = '10000000-0000-4000-8000-000000000005';
    broken.exercises[0].sets[0].reps = 0;
    await assert.rejects(() => run(broken), /invalid reps/);
    const malformedExercises = structuredClone(graphs[0]);
    malformedExercises.id = '20000000-0000-4000-8000-000000000006';
    malformedExercises.exercises = null;
    await assert.rejects(() => run(malformedExercises), /import requires exercises/);
    const malformedSets = structuredClone(graphs[0]);
    malformedSets.id = '20000000-0000-4000-8000-000000000007';
    malformedSets.exercises[0].sets = null;
    await assert.rejects(() => run(malformedSets), /import requires completed sets/);
    await db.exec('reset role');
    assert.equal((await db.query('select count(*)::int as n from public.workout_sessions')).rows[0].n, 2);
    assert.equal((await db.query('select count(*)::int as n from public.sets')).rows[0].n, 3);
    assert.equal((await db.query('select weight_kg from public.sets order by set_number')).rows[0].weight_kg, '0');
    // The same ordinary graph consumed by history, analytics and athlete context.
    const history = (await db.query(`select w.*, (select json_agg(se.*) from
      (select e.*, (select json_agg(s.* order by s.set_number) from public.sets s where s.session_exercise_id=e.id) as sets
       from public.session_exercises e where e.session_id=w.id order by e.order_index) se) as session_exercises
      from public.workout_sessions w where user_id=$1 and is_finished=true`, [user])).rows;
    assert.equal(history.length, 2);
    const firstImported = history.find(workout => workout.id === firstGraph.id);
    assert.equal(sessionVolume(firstImported), 480);
    assert.equal(firstImported.session_exercises[0].exercise_id, 'bench');
    const tables = {};
    for (const spec of EXPORT_TABLES) tables[spec.name] = [];
    for (const name of ['workout_sessions','session_exercises','sets']) tables[name] = (await db.query(`select * from public.${name}`)).rows;
    const archive = exportFiles(tables);
    assert.ok(archive['sets.csv'].includes('weight_kg'));
    await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',false);`);
    await assert.rejects(() => run(firstGraph), /not available/);
    await db.exec("select set_config('request.jwt.claim.sub','',false)");
    await assert.rejects(() => run(graphs[1]), /authentication required/);
    await db.exec('reset role; set role anon');
    await assert.rejects(() => run(graphs[1]), /permission denied/);
  } finally { await db.close(); }
});
