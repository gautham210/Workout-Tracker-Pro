import test from 'node:test';
import assert from 'node:assert/strict';
import { unzipSync, strFromU8 } from 'fflate';
import { collectExport, EXPORT_TABLES, toCsv } from '../shared/dataExport.js';
import { prepareExport } from '../src/product/exportData.js';
import { pendingKey } from '../src/product/pendingSync.js';

// Independent RFC4180-style reader retains quotedness to distinguish null/empty.
function parseCsv(csv) {
  const rows = []; let row = []; let text = ''; let quoted = false; let inQuote = false;
  csv = csv.replace(/^\uFEFF/, '');
  const cell = () => { row.push(quoted ? text : text === '' ? null : text); text = ''; quoted = false; };
  for (let i = 0; i < csv.length; i++) {
    const c = csv[i];
    if (inQuote) {
      if (c === '"' && csv[i + 1] === '"') { text += '"'; i++; }
      else if (c === '"') inQuote = false;
      else text += c;
    } else if (c === '"') { quoted = true; inQuote = true; }
    else if (c === ',') cell();
    else if (c === '\r' && csv[i + 1] === '\n') { cell(); rows.push(row); row = []; i++; }
    else text += c;
  }
  return rows;
}

function clientFixture(tables = {}, { pageCap = 1, account = () => 'a' } = {}) {
  const queries = [];
  return {
    queries,
    auth: {
      getUser: async () => ({ data: { user: { id: account() } } }),
      getSession: async () => ({ data: { session: { user: { id: account() }, access_token: 'NEVER_EXPORT' } } }),
    },
    from(name) {
      const spec = EXPORT_TABLES.find((table) => table.name === name);
      let owner; let cursor;
      const query = {
        select: () => query, order: () => query, limit: () => query, abortSignal: () => query,
        eq: (key, value) => { owner = [key, value]; return query; },
        gt: (_key, value) => { cursor = value; return query; },
        then(resolve) {
          if (spec.owner) assert.deepEqual(owner, [spec.owner, 'a']);
          queries.push({ name, cursor });
          const data = (tables[name] || []).filter((row) => cursor == null || row[spec.key] > cursor).slice(0, pageCap);
          resolve({ data: data.map((row) => ({ ...row })), error: null });
        },
      };
      return query;
    },
  };
}

test('CSV round trip preserves Unicode, commas, quotes, line breaks, null and zero', () => {
  const rows = parseCsv(toCsv(['name', 'note', 'zero', 'missing', 'empty'], [{
    name: 'தமிழ், café 🏋', note: 'A "quoted" set\r\nnext line', zero: 0, missing: null, empty: '',
  }]));
  assert.deepEqual(rows[1], ['தமிழ், café 🏋', 'A "quoted" set\r\nnext line', '0', null, '']);
});

test('spreadsheet formulas are escaped, including whitespace prefixes and original apostrophes', () => {
  for (const value of ['=SUM(1,2)', ' +CMD', '-1+2', '@SUM(A1)', '\tformula', "'original"]) {
    const escaped = parseCsv(toCsv(['value'], [{ value }]))[1][0];
    assert.equal(escaped[0], "'");
    assert.equal(escaped.slice(1), value);
  }
});

test('pagination continues through short server pages, preserves unfinished sessions, and strips extra fields', async () => {
  const client = clientFixture({ workout_sessions: [
    { id: '1', user_id: 'a', is_finished: false, access_token: 'NEVER_EXPORT' },
    { id: '2', user_id: 'a', is_finished: true },
  ] });
  const tables = await collectExport(client, 'a');
  assert.equal(tables.workout_sessions.length, 2);
  assert.equal(tables.workout_sessions[0].is_finished, false);
  assert.equal('access_token' in tables.workout_sessions[0], false);
  assert.equal(client.queries.filter((q) => q.name === 'workout_sessions').length, 3);
});

test('export rejects missing auth, switched accounts, unauthorized rows and oversized exports', async () => {
  await assert.rejects(collectExport(clientFixture(), ''), /Sign in/);
  await assert.rejects(collectExport(clientFixture({}, { account: () => 'b' }), 'a'), /account changed/);
  await assert.rejects(collectExport(clientFixture({ workout_sessions: [{ id: '1', user_id: 'b' }] }), 'a'), /ownership/);
  await assert.rejects(collectExport(clientFixture({ workout_sessions: [{ id: '1', user_id: 'a' }] }), 'a', { maxRows: 0 }), /too large/);
  await assert.rejects(collectExport(clientFixture({ workout_sessions: [{ id: '1', user_id: 'a' }] }), 'a', { maxCharacters: 1 }), /memory safety/);
  let reads = 0;
  await assert.rejects(collectExport(clientFixture({}, { account: () => ++reads > 2 ? 'b' : 'a' }), 'a'), /account changed/);
});

test('ZIP round trip contains every table and local pending data but no auth credentials', async () => {
  const client = clientFixture({ workout_sessions: [{ id: '1', user_id: 'a', notes: 'héllo' }] });
  const raw = JSON.stringify([{ graph: { id: 'local', exercises: [{ exercise_id: 'bench', sets: [{ id: 's', reps: 0, weight_kg: null }] }] }, labels: { bench: { name: 'Bench' } } }]);
  const storage = { getItem: (key) => key === pendingKey('a') ? raw : null };
  const archive = await prepareExport(client, 'a', { storage });
  const files = unzipSync(archive);
  const manifest = JSON.parse(strFromU8(files['manifest.json']));
  for (const spec of EXPORT_TABLES) assert.ok(files[`${spec.name}.csv`]);
  assert.equal(manifest.files['workout_sessions.csv'].records, 1);
  assert.equal(manifest.files['local_sets.csv'].records, 1);
  assert.equal(manifest.files['local_exercises.csv'].records, 1);
  assert.equal(manifest.units.weight, 'kg');
  assert.equal(parseCsv(strFromU8(files['local_sets.csv']))[1][3], 'Bench');
  assert.ok(Object.values(files).every((file) => !strFromU8(file).includes('NEVER_EXPORT')));
});

test('corrupt local data and cancellation fail without producing an incomplete archive', async () => {
  await assert.rejects(prepareExport(clientFixture(), 'a', { storage: { getItem: () => '{broken' } }));
  const controller = new AbortController(); controller.abort();
  await assert.rejects(collectExport(clientFixture(), 'a', { signal: controller.signal }), { name: 'AbortError' });
});
