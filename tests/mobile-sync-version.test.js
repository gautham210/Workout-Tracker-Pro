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
    './db': { getDb: async () => db, inFlightOutboxIds: new Set(), withWriteLock: (fn) => fn() },
    './supabase': { supabase: {
      auth: { getSession: async () => ({ data: { session: { user: { id: account } } } }) },
      rpc: (...args) => send(...args),
      from: () => ({ delete: () => ({ eq: () => ({ eq: async () => ({ error: null }) }) }) }),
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

test('expired JWT RPC error refreshes session and keeps outbox row pending instead of failed', async () => {
  let refreshCalls = 0;
  let rpcCalls = 0;
  const h = harness(async () => {
    rpcCalls++;
    return { error: { code: 'PGRST301', message: 'JWT expired' } };
  });
  // Inject refreshSession onto the mocked supabase.auth in the sandbox by using a fresh custom harness
  h.sqlite.close();
  const { DatabaseSync: SqliteDb } = await import('node:sqlite');
  const sqlite = new SqliteDb(':memory:');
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
    './db': { getDb: async () => db, inFlightOutboxIds: new Set(), withWriteLock: (fn) => fn() },
    './supabase': {
      supabase: {
        auth: {
          getSession: async () => ({ data: { session: { user: { id: 'a' } } } }),
          refreshSession: async () => { refreshCalls++; return { data: { session: { user: { id: 'a' } } } }; },
        },
        rpc: async () => {
          rpcCalls++;
          return { error: { code: 'PGRST301', message: 'JWT expired' } };
        },
        from: () => ({ delete: () => ({ eq: () => ({ eq: async () => ({ error: null }) }) }) }),
      },
    },
    './api': { isOfflineError: () => false },
  };
  const source = readFileSync(new URL('../mobile/lib/sync.ts', import.meta.url), 'utf8');
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports = {};
  vm.runInNewContext(compiled, {
    exports,
    require: (name) => {
      if (!(name in dependencies)) throw new Error(`Unexpected dependency: ${name}`);
      return dependencies[name];
    },
    console,
    setInterval,
    clearInterval,
  });
  try {
    await exports.queueCompletedWorkout('a', { id: 'w-jwt', exercises: [] });
    await exports.processOutbox('a');
    const row = sqlite.prepare('SELECT status, attempts, last_error FROM sync_outbox').get();
    assert.equal(refreshCalls, 1);
    assert.equal(rpcCalls, 1);
    assert.equal(row.status, 'pending');
    assert.equal(row.attempts, 0);
    assert.match(row.last_error, /JWT expired/);
  } finally {
    sqlite.close();
  }
});

test('delete_workout outbox operation removes remote session and marks entry synced', async () => {
  const { DatabaseSync: SqliteDb } = await import('node:sqlite');
  const sqlite = new SqliteDb(':memory:');
  sqlite.exec(`CREATE TABLE sync_outbox (
    id TEXT PRIMARY KEY, user_id TEXT, operation TEXT, payload TEXT,
    status TEXT, attempts INTEGER, last_error TEXT, next_attempt_at TEXT,
    created_at TEXT, updated_at TEXT)`);
  const db = {
    runAsync: async (sql, args = []) => sqlite.prepare(sql).run(...args),
    getAllAsync: async (sql, args = []) => sqlite.prepare(sql).all(...args),
    getFirstAsync: async (sql, args = []) => sqlite.prepare(sql).get(...args),
  };
  const deleted = [];
  const dependencies = {
    'react-native': { AppState: { addEventListener: () => ({ remove() {} }) } },
    './db': { getDb: async () => db, inFlightOutboxIds: new Set(), withWriteLock: (fn) => fn() },
    './supabase': {
      supabase: {
        auth: { getSession: async () => ({ data: { session: { user: { id: 'a' } } } }) },
        rpc: async () => { throw new Error('rpc should not run for delete_workout'); },
        from: (table) => ({
          delete: () => ({
            eq: (_col1, idVal) => ({
              eq: async (_col2, uidVal) => {
                deleted.push({ table, id: idVal, userId: uidVal });
                return { error: null };
              },
            }),
          }),
        }),
      },
    },
    './api': { isOfflineError: () => false },
  };
  const source = readFileSync(new URL('../mobile/lib/sync.ts', import.meta.url), 'utf8');
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports = {};
  vm.runInNewContext(compiled, {
    exports,
    require: (name) => {
      if (!(name in dependencies)) throw new Error(`Unexpected dependency: ${name}`);
      return dependencies[name];
    },
    console,
    setInterval,
    clearInterval,
  });
  try {
    const now = new Date().toISOString();
    sqlite.prepare(
      "INSERT INTO sync_outbox (id, user_id, operation, payload, status, attempts, last_error, next_attempt_at, created_at, updated_at) VALUES (?, ?, 'delete_workout', ?, 'pending', 0, NULL, ?, ?, ?)",
    ).run('delete:sess-99', 'a', JSON.stringify({ id: 'sess-99' }), now, now, now);
    await exports.processOutbox('a');
    assert.deepEqual(deleted, [{ table: 'workout_sessions', id: 'sess-99', userId: 'a' }]);
    const row = sqlite.prepare("SELECT status FROM sync_outbox WHERE id = 'delete:sess-99'").get();
    assert.equal(row.status, 'synced');
    assert.equal(exports.getSyncState(), 'synced');
  } finally {
    sqlite.close();
  }
});

test('mobile SetRow sanitizeSetInput rejects reps > 500 and weights > 1000', () => {
  const source = readFileSync(new URL('../mobile/components/SetRow.tsx', import.meta.url), 'utf8');
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React },
  }).outputText;
  const exports = {};
  const reactMock = {
    default: { createElement: () => null },
    memo: (x) => x,
    useCallback: (fn) => fn,
  };
  vm.runInNewContext(compiled, {
    exports,
    require: (name) => {
      if (name === 'react') return reactMock;
      if (name === 'react-native') return { StyleSheet: { create: (styles) => styles } };
      if (name === 'lucide-react-native') return {};
      throw new Error(`Unexpected: ${name}`);
    },
  });
  assert.equal(exports.sanitizeSetInput('reps', '500'), '500');
  assert.equal(exports.sanitizeSetInput('reps', '501'), null);
  assert.equal(exports.sanitizeSetInput('weight', '1000'), '1000');
  assert.equal(exports.sanitizeSetInput('weight', '1000.5'), null);
});

test('mobile db getUnsyncedCount counts delete_workout, deleteFinishedSession skips unsent tombstones, and pullRemoteSessions aborts after signout', async () => {
  const { DatabaseSync: SqliteDb } = await import('node:sqlite');
  const sqlite = new SqliteDb(':memory:');
  const pragmas = [];
  const db = {
    execAsync: async (sql) => {
      if (/PRAGMA/i.test(sql)) pragmas.push(sql);
      sqlite.exec(sql);
    },
    runAsync: async (sql, args = []) => sqlite.prepare(sql).run(...args),
    getAllAsync: async (sql, args = []) => sqlite.prepare(sql).all(...args),
    getFirstAsync: async (sql, args = []) => sqlite.prepare(sql).get(...args),
    withTransactionAsync: async (fn) => {
      sqlite.exec('BEGIN');
      try { await fn(); sqlite.exec('COMMIT'); } catch (e) { sqlite.exec('ROLLBACK'); throw e; }
    },
  };
  let remotePullData = [];
  let onRemotePull = null;
  const source = readFileSync(new URL('../mobile/lib/db.ts', import.meta.url), 'utf8');
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports = {};
  vm.runInNewContext(compiled, {
    exports,
    require: (name) => {
      if (name === 'expo-sqlite') return { openDatabaseAsync: async () => db };
      if (name === 'expo-crypto') return { randomUUID: () => '00000000-0000-4000-8000-000000000099' };
      if (name === './api') return { isOfflineError: () => false };
      if (name === './supabase') {
        return {
          supabase: {
            from: () => {
              const q = {
                select: () => q,
                eq: () => q,
                order: () => q,
                limit: async () => {
                  onRemotePull?.();
                  return { data: remotePullData, error: null };
                },
              };
              return q;
            },
          },
        };
      }
      throw new Error(`Unexpected: ${name}`);
    },
    console,
  });

  try {
    await exports.initDb();
    assert.ok(pragmas.some((p) => /journal_mode\s*=\s*WAL/i.test(p) && /busy_timeout\s*=\s*5000/i.test(p)));
    const now = new Date().toISOString();

    // Case 1: Unsent finished session (pending, attempts = 0) deleted offline leaves 0 tombstones
    sqlite.prepare("INSERT INTO workout_sessions (id, user_id, date, is_finished, created_at, updated_at) VALUES ('s-unsent', 'u1', ?, 1, ?, ?)").run(now, now, now);
    sqlite.prepare("INSERT INTO sync_outbox (id, user_id, operation, payload, status, attempts, created_at, updated_at) VALUES ('workout:s-unsent', 'u1', 'sync_workout_graph', '{}', 'pending', 0, ?, ?)").run(now, now);
    await exports.deleteFinishedSession('u1', 's-unsent');
    assert.equal(await exports.getUnsyncedCount('u1'), 0);

    // Case 2: Already-synced finished session deleted offline queues delete_workout counted by getUnsyncedCount
    sqlite.prepare("INSERT INTO workout_sessions (id, user_id, date, is_finished, created_at, updated_at) VALUES ('s-synced', 'u1', ?, 1, ?, ?)").run(now, now, now);
    sqlite.prepare("INSERT INTO sync_outbox (id, user_id, operation, payload, status, attempts, created_at, updated_at) VALUES ('workout:s-synced', 'u1', 'sync_workout_graph', '{}', 'synced', 0, ?, ?)").run(now, now);
    await exports.deleteFinishedSession('u1', 's-synced');
    assert.equal(await exports.getUnsyncedCount('u1'), 1);

    // Case 3: In-flight pullRemoteSessions for u1 aborts before writing if sign-out clears activeSyncUserId
    exports.setActiveSyncUserId('u1');
    remotePullData = [{ id: 's-remote', date: now, session_exercises: [] }];
    onRemotePull = () => exports.setActiveSyncUserId(null);
    await exports.pullRemoteSessions('u1');
    assert.equal(sqlite.prepare("SELECT id FROM workout_sessions WHERE id = 's-remote'").get(), undefined);
  } finally {
    sqlite.close();
  }
});
