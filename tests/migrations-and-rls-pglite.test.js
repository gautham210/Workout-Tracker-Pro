import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';

const MIGRATIONS_DIR = join(process.cwd(), 'supabase', 'migrations');
const PENDING_FILE = join(process.cwd(), 'supabase', 'pending', '20260923000000_least_privilege_hardening.sql');
const PROPOSED_IMPORT = join(process.cwd(), 'supabase', 'proposed', '20261022000000_insert_only_workout_import.sql');
const PROPOSED_HARDENING = join(process.cwd(), 'supabase', 'proposed', '20261127000000_schema_and_metrics_hardening.sql');

const USER_A = '00000000-0000-4000-8000-00000000aaa1';
const USER_B = '00000000-0000-4000-8000-00000000bbb1';

async function setupPglite() {
  const db = new PGlite();
  await db.exec(`
    create schema auth;
    create table auth.users (
      instance_id uuid,
      id uuid primary key,
      aud text,
      role text,
      email text,
      encrypted_password text,
      email_confirmed_at timestamptz,
      raw_app_meta_data jsonb default '{}'::jsonb,
      raw_user_meta_data jsonb default '{}'::jsonb,
      created_at timestamptz default now(),
      updated_at timestamptz default now()
    );
    create role anon;
    create role authenticated;
    grant usage on schema public, auth to anon, authenticated;
    alter default privileges in schema public grant select, insert, update, delete, truncate, references, trigger on tables to anon, authenticated;
    create or replace function auth.uid() returns uuid language sql stable as $$
      select coalesce(
        nullif(current_setting('request.jwt.claim.sub', true), ''),
        nullif((nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'), '')
      )::uuid
    $$;
    create or replace function auth.role() returns text language sql stable as $$
      select coalesce(
        nullif((nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role'), ''),
        current_user::text
      )
    $$;
    create or replace function public.gen_salt(text) returns text language sql as $$ select 'salt' $$;
    create or replace function public.crypt(text, text) returns text language sql as $$ select 'hash' $$;
  `);
  return db;
}

function readMigration(path) {
  return readFileSync(path, 'utf8').replace(/^\s*create\s+extension\s+if\s+not\s+exists\s+pgcrypto\s*;/gim, '-- pgcrypto built-in in PGlite');
}

test('embedded PostgreSQL: all 10 migrations apply twice cleanly + pending + proposed hardening & full cross-user RLS', async () => {
  const db = await setupPglite();
  try {
    const migrationFiles = readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith('.sql')).sort();
    assert.equal(migrationFiles.length, 10, 'expected all 10 canonical migrations');

    // Run twice sequentially to prove real PostgreSQL idempotency (not regex-only checks).
    for (let pass = 1; pass <= 2; pass++) {
      for (const file of migrationFiles) {
        const sql = readMigration(join(MIGRATIONS_DIR, file));
        await db.exec(sql);
      }
    }

    // Apply staged pending least-privilege hardening + both proposed files.
    await db.exec(readMigration(PENDING_FILE));
    await db.exec(readMigration(PROPOSED_IMPORT));
    await db.exec(readMigration(PROPOSED_HARDENING));

    // Verify trigger handle_new_user still works after pending hardening (profiles not broken).
    await db.exec(`
      insert into auth.users (id, email, raw_user_meta_data)
      values
        ('${USER_A}', 'a@example.com', '{"name":"User A"}'),
        ('${USER_B}', 'b@example.com', '{"name":"User B"}');
    `);
    const profiles = (await db.query('select id, name from public.profiles order by name')).rows;
    assert.equal(profiles.length, 2);

    // Verify exercises.visual_key repair and FK index existence.
    const badVisualKeys = (await db.query('select count(*)::int as n from public.exercises where visual_key = slug and visual_key is distinct from movement_pattern and movement_pattern is not null')).rows[0].n;
    assert.equal(badVisualKeys, 0, 'visual_key must match movement_pattern rather than slug');
    const fkIndex = (await db.query("select to_regclass('public.session_exercises_exercise_id_idx') as idx")).rows[0].idx;
    assert.ok(fkIndex, 'session_exercises_exercise_id_idx should exist');

    // Seed User A data as authenticated User A via RPCs and direct RLS-scoped tables.
    const exId = (await db.query("select id from public.exercises where slug = 'barbell-bench-press'")).rows[0].id;
    const sessionId = '11111111-1111-4111-8111-111111111111';
    const seId = '22222222-2222-4222-8222-222222222222';
    const set1 = '33333333-3333-4333-8333-333333333331';
    const set2 = '33333333-3333-4333-8333-333333333332';

    await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${USER_A}', false);`);
    await db.query('select public.sync_workout_graph($1::jsonb)', [JSON.stringify({
      id: sessionId,
      is_finished: true,
      date: '2026-05-01T10:00:00.000Z',
      split_type: 'custom',
      split_day: 'Push',
      notes: 'User A workout',
      duration_minutes: 45,
      exercises: [{
        id: seId,
        exercise_id: exId,
        order_index: 0,
        notes: 'Paused',
        rest_seconds: 90,
        sets: [
          { id: set1, set_number: 1, weight_kg: 80, reps: 8, completed: true, rpe: 8, rir: 2, is_warmup: false, notes: null },
          { id: set2, set_number: 2, weight_kg: 80, reps: 8, completed: true, rpe: 9, rir: 1, is_warmup: false, notes: null },
        ],
      }],
    })]);

    // Verify sync_workout_graph prunes removed set2 on re-sync.
    await db.query('select public.sync_workout_graph($1::jsonb)', [JSON.stringify({
      id: sessionId,
      is_finished: true,
      date: '2026-05-01T10:00:00.000Z',
      split_type: 'custom',
      split_day: 'Push',
      notes: 'Updated',
      duration_minutes: 40,
      exercises: [{
        id: seId,
        exercise_id: exId,
        order_index: 0,
        sets: [{ id: set1, set_number: 1, weight_kg: 82.5, reps: 8, completed: true }],
      }],
    })]);
    const remainingSets = (await db.query('select id, weight_kg from public.sets')).rows;
    assert.equal(remainingSets.length, 1);
    assert.equal(Number(remainingSets[0].weight_kg), 82.5);

    // Verify save_athlete_metrics: profile/target-only update does NOT insert null body_metrics_logs row, and clears legacy age.
    await db.exec('reset role');
    await db.query('update public.profiles set age = 42 where id = $1', [USER_A]);
    await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${USER_A}', false);`);
    await db.query('select public.save_athlete_metrics($1::jsonb)', [JSON.stringify({ height_cm: 178, age: 30, target_calories: 2400 })]);
    assert.equal((await db.query('select count(*)::int as n from public.body_metrics_logs')).rows[0].n, 0);
    await db.query('select public.save_athlete_metrics($1::jsonb)', [JSON.stringify({ logged_at: '2026-05-01', weight_kg: 76.5 })]);
    assert.equal((await db.query('select count(*)::int as n from public.body_metrics_logs')).rows[0].n, 1);
    const profA = (await db.query('select age, birth_year from public.profiles where id = $1', [USER_A])).rows[0];
    assert.equal(profA.age, null, 'legacy age must be cleared when birth_year is updated');
    assert.ok(profA.birth_year > 1980);

    // Verify direct birth_year update also refreshes birth_year and clears stale legacy age.
    await db.exec('reset role');
    await db.query('update public.profiles set age = 41 where id = $1', [USER_A]);
    await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${USER_A}', false);`);
    await db.query('select public.save_athlete_metrics($1::jsonb)', [JSON.stringify({ birth_year: 1994 })]);
    const profA2 = (await db.query('select age, birth_year from public.profiles where id = $1', [USER_A])).rows[0];
    assert.equal(profA2.age, null, 'legacy age must be cleared when direct birth_year is provided');
    assert.equal(profA2.birth_year, 1994);

    // Seed User A food entry, bodyweight log, and preferences.
    await db.query("insert into public.food_entries (user_id, logged_at, name, calories) values ($1, now(), 'A meal', 500)", [USER_A]);
    await db.query("insert into public.athlete_preferences (user_id, available_equipment) values ($1, array['Barbell'])", [USER_A]);

    // Rate-limit RPC works and direct table access is denied.
    await assert.rejects(() => db.query('select * from public.api_rate_limits'), /permission denied/);
    const rl = (await db.query("select public.consume_api_rate_limit('parse-food') as res")).rows[0].res;
    assert.equal(rl.allowed, true);

    // Switch to User B: zero cross-user SELECT / UPDATE / DELETE / INSERT / RPC access.
    await db.exec(`reset role; set role authenticated; select set_config('request.jwt.claim.sub', '${USER_B}', false);`);
    for (const tbl of ['workout_sessions', 'session_exercises', 'sets', 'bodyweight_logs', 'athlete_preferences', 'body_metrics_logs', 'nutrition_targets', 'food_entries']) {
      const rows = (await db.query(`select * from public.${tbl}`)).rows;
      assert.equal(rows.length, 0, `User B must see 0 rows in ${tbl}`);
    }
    const profilesVisibleToB = (await db.query('select id from public.profiles')).rows;
    assert.deepEqual(profilesVisibleToB.map((r) => r.id), [USER_B]);

    // User B cannot update or delete User A rows.
    assert.equal((await db.query("update public.workout_sessions set split_day = 'Hijack'")).affectedRows, 0);
    assert.equal((await db.query('delete from public.food_entries')).affectedRows, 0);

    // User B cannot spoof user_id on INSERT or overwrite User A's session via sync_workout_graph / import_workout_graph.
    await assert.rejects(() => db.query("insert into public.food_entries (user_id, name, calories) values ($1, 'Spoof', 1)", [USER_A]), /row-level security|check/);
    await assert.rejects(() => db.query('select public.sync_workout_graph($1::jsonb)', [JSON.stringify({ id: sessionId, is_finished: true, date: '2026-05-01T10:00:00.000Z', exercises: [] })]), /does not belong to current user/);
    await assert.rejects(() => db.query('select public.import_workout_graph($1::jsonb)', [JSON.stringify({ id: sessionId, is_finished: true, date: '2026-05-01T10:00:00.000Z', exercises: [{ exercise_id: exId, sets: [{ weight_kg: 10, reps: 5 }] }] })]), /not available/);

    // User B cannot TRUNCATE tables.
    await assert.rejects(() => db.query('truncate public.workout_sessions'), /permission denied/);

    // Switch to anon: denied across all user and catalog tables.
    await db.exec(`reset role; set role anon; select set_config('request.jwt.claim.sub', '', false);`);
    for (const tbl of ['profiles', 'exercises', 'workout_sessions', 'session_exercises', 'sets', 'body_metrics_logs', 'food_entries', 'api_rate_limits']) {
      await assert.rejects(() => db.query(`select * from public.${tbl}`), /permission denied/);
    }
    await assert.rejects(() => db.query('truncate public.workout_sessions'), /permission denied/);

    // Clear test rows and execute fixed tests/sql/rls-cross-user.sql directly against this hardened DB.
    await db.exec('reset role; delete from public.food_entries; delete from public.body_metrics_logs; delete from public.workout_sessions;');
    const rlsProbeSql = readFileSync(join(process.cwd(), 'tests', 'sql', 'rls-cross-user.sql'), 'utf8');
    await db.exec(rlsProbeSql);
  } finally {
    await db.close();
  }
});
