import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import vm from 'node:vm';
import ts from 'typescript';

// Execute the real native engine with real SQLite statements. Only native device
// lifecycle and network transport are replaced; no production database is used.
function harness(send) {
  let account = 'a';
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(`CREATE TABLE sync_outbox (
    id TEXT PRIMARY KEY, user_id TEXT, operation TEXT, payload TEXT,
    status TEXT, attempts INTEGER, last_error TEXT, next_attempt_at TEXT,
    created_at TEXT, updated_at TEXT)`);
  const db = {
    runAsync: async (sql, args = []) => sqlite.prepare(sql).run(...args),
    getAllAsync: async (sql, args = []) => sqlite.prepare(sql).all(...args),
    getFirstAsync: async (sql, args = []) => sqlite.prepare(sql).get(...args),
  };
  const dependencies = {
    'react-native': { AppState: { addEventListener: () => ({ remove() {} }) } },
    './db': { getDb: async () => db, inFlightOutboxIds: new Set() },
    './supabase': { supabase: {
      auth: { getSession: async () => ({ data: { session: { user: { id: account } } } }) },
      rpc: (...args) => send(...args),
    } },
    './api': { isOfflineError: () => false },
  };
  const source = readFileSync(new URL('../mobile/lib/sync.ts', import.meta.url), 'utf8');
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports = {};
  vm.runInNewContext(compiled, {
    exports, require: (name) => {
      if (!(name in dependencies)) throw new Error(`Unexpected dependency: ${name}`);
      return dependencies[name];
    }, console, setInterval, clearInterval,
  });
  return { engine: exports, sqlite, row: () => sqlite.prepare('SELECT * FROM sync_outbox').get(),
    switchAccount: (id) => { account = id; exports.resetSyncState(id); } };
}

test('account switch during upload drains the new owner without reviving the old account state', async () => {
  let finishOld;
  const sent = [];
  const h = harness(async (_name, { p_workout }) => {
    sent.push(p_workout.id);
    if (p_workout.id === 'old') return new Promise((resolve) => { finishOld = resolve; });
    return {};
  });
  try {
    await h.engine.queueCompletedWorkout('a', { id: 'old', exercises: [] });
    const first = h.engine.processOutbox('a');
    while (!finishOld) await new Promise((resolve) => setImmediate(resolve));
    h.switchAccount('b');
    await h.engine.queueCompletedWorkout('b', { id: 'new', exercises: [] });
    const second = h.engine.processOutbox('b');
    finishOld({});
    await Promise.all([first, second]);
    assert.deepEqual(sent, ['old', 'new']);
    const rows = h.sqlite.prepare('SELECT user_id, status FROM sync_outbox ORDER BY user_id').all();
    assert.equal(rows[0].status, 'pending'); // safe idempotent retry when A returns
    assert.equal(rows[1].status, 'synced');
    assert.equal(h.engine.getSyncState(), 'synced');
  } finally { h.sqlite.close(); }
});

for (const rejectOld of [false, true]) {
  test(`native ${rejectOld ? 'failure' : 'success'} cannot acknowledge a newer queued graph`, async () => {
    let calls = 0;
    const h = harness(async () => {
      calls++;
      if (calls === 1) {
        await h.engine.queueCompletedWorkout('a', { id: 'workout', notes: 'new edit', exercises: [] });
        return rejectOld ? { error: { code: '22023', message: 'old graph invalid' } } : {};
      }
      return {};
    });
    try {
      await h.engine.queueCompletedWorkout('a', { id: 'workout', notes: 'old edit', exercises: [] });
      await h.engine.processOutbox('a');
      assert.equal(h.row().status, 'pending');
      assert.equal(h.row().attempts, 0);
      assert.equal(h.row().last_error, null);
      assert.equal(JSON.parse(h.row().payload).notes, 'new edit');
      assert.equal(h.engine.getSyncState(), 'local_only');
      await h.engine.processOutbox('a', true);
      assert.equal(h.row().status, 'synced');
      assert.equal(h.engine.getSyncState(), 'synced');
      assert.equal(calls, 2);
    } finally { h.sqlite.close(); }
  });
}
