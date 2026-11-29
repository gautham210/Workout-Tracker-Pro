/** Versioned, explicit export contract. Never serialize a session or auth object. */
export const EXPORT_TABLES = [
  { name: 'profiles', owner: 'id', key: 'id', columns: 'id,name,tagline,height_cm,age,gender,birth_year,sex,training_goal,activity_level,experience_level,preferred_session_minutes,units,include_rest_days,rest_days,custom_split,active_loop,created_at,updated_at' },
  { name: 'athlete_preferences', owner: 'user_id', key: 'user_id', columns: 'user_id,available_equipment,preferred_exercises,excluded_exercises,nutrition_preferences,updated_at' },
  { name: 'workout_sessions', owner: 'user_id', key: 'id', columns: 'id,user_id,date,split_type,split_day,notes,duration_minutes,is_finished,created_at,updated_at' },
  { name: 'session_exercises', owner: 'workout_sessions.user_id', key: 'id', join: 'workout_sessions!inner(user_id)', columns: 'id,session_id,exercise_id,order_index,notes,rest_seconds,created_at' },
  { name: 'sets', owner: 'session_exercises.workout_sessions.user_id', key: 'id', join: 'session_exercises!inner(workout_sessions!inner(user_id))', columns: 'id,session_exercise_id,set_number,weight_kg,reps,completed,rpe,rir,is_warmup,notes,created_at' },
  { name: 'bodyweight_logs', owner: 'user_id', key: 'id', columns: 'id,user_id,date,weight_kg,created_at' },
  { name: 'body_metrics_logs', owner: 'user_id', key: 'id', columns: 'id,user_id,logged_at,weight_kg,waist_cm,neck_cm,chest_cm,hips_cm,notes,created_at' },
  { name: 'nutrition_targets', owner: 'user_id', key: 'user_id', columns: 'user_id,calories,protein_g,carbs_g,fat_g,fiber_g,water_ml,source,updated_at' },
  { name: 'food_entries', owner: 'user_id', key: 'id', columns: 'id,user_id,logged_at,meal_type,name,calories,protein_g,carbs_g,fat_g,fiber_g,source,confidence,assumptions,created_at' },
  { name: 'exercises', key: 'id', columns: 'id,name,slug,muscle_group,description,aliases,equipment,movement_pattern,difficulty,primary_muscles,secondary_muscles,instructions,form_cues,common_mistakes,safety_notes,visual_key,created_at' },
];

export function csvCell(value) {
  if (value == null) return '';
  let text = typeof value === 'object' ? JSON.stringify(value) : String(value);
  // Reversible spreadsheet formula protection. Also escape original apostrophes.
  if (typeof value === 'string' && (/^[\s]*[=+@-]/u.test(text) || /^[\t\r\n']/u.test(text))) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
}

export function toCsv(columns, rows) {
  return '\uFEFF' + columns.map(csvCell).join(',') + '\r\n' +
    rows.map((row) => columns.map((column) => csvCell(row[column])).join(',')).join('\r\n') +
    (rows.length ? '\r\n' : '');
}

export async function assertExportOwner(client, userId, verified = false) {
  if (!userId) throw new Error('Sign in before exporting.');
  const result = verified ? await client.auth.getUser() : await client.auth.getSession();
  const actual = verified ? result.data?.user?.id : result.data?.session?.user?.id;
  if (result.error || actual !== userId) throw new Error('Your account changed or expired. Sign in and restart the export.');
}

/** Keyset pagination continues to an empty page, even if the server caps pages. */
export async function collectExport(client, userId, { signal, onProgress = () => {}, maxRows = 250000, maxCharacters = 20000000 } = {}) {
  await assertExportOwner(client, userId, true);
  const tables = {};
  let total = 0;
  let characters = 0;
  for (const spec of EXPORT_TABLES) {
    let cursor;
    const rows = [];
    const seen = new Set();
    while (true) {
      signal?.throwIfAborted();
      await assertExportOwner(client, userId);
      let query = client.from(spec.name).select(spec.columns + (spec.join ? `,${spec.join}` : ''))
        .order(spec.key, { ascending: true }).limit(500);
      if (spec.owner) query = query.eq(spec.owner, userId);
      if (cursor != null) query = query.gt(spec.key, cursor);
      if (signal) query = query.abortSignal(signal);
      const { data, error } = await query;
      if (error || !Array.isArray(data)) throw new Error(`Could not export ${spec.name}. Check your connection and retry.`, { cause: error });
      if (!data.length) break;
      for (const row of data) {
        const owner = spec.owner?.split('.').reduce((value, part) => value?.[part], row);
        if (spec.owner && owner !== userId) throw new Error('Export stopped: record ownership could not be verified.');
        if (row[spec.key] == null || seen.has(row[spec.key])) throw new Error('Export pagination did not advance. No incomplete file was downloaded.');
        seen.add(row[spec.key]);
        const projected = Object.fromEntries(spec.columns.split(',').map((column) => [column, row[column] ?? null]));
        characters += JSON.stringify(projected).length;
        if (characters > maxCharacters) throw new Error('This export exceeds the browser memory safety limit. No partial archive was created.');
        rows.push(projected);
        if (++total > maxRows) throw new Error('This export is too large for a browser download. No partial archive was created.');
      }
      cursor = data.at(-1)[spec.key];
      onProgress({ table: spec.name, records: total });
    }
    tables[spec.name] = rows;
  }
  await assertExportOwner(client, userId, true);
  signal?.throwIfAborted();
  return tables;
}

export function exportFiles(tables, { startedAt, completedAt = new Date().toISOString(), localFiles = {} } = {}) {
  const files = {};
  const manifest = {
    schemaVersion: 1, startedAt, completedAt,
    units: { weight: 'kg', measurements: 'cm', duration: 'minutes', rest: 'seconds', energy: 'kcal' },
    encoding: 'UTF-8 with BOM; RFC 4180 quoting and CRLF records',
    nulls: 'Unquoted empty field is missing/null; quoted empty string is empty text; numeric zero is 0.',
    strings: 'Apostrophe prepended to formula-like strings and original leading apostrophes. Remove one prefix apostrophe when decoding those strings. Arrays/objects are JSON.',
    dates: 'Database timestamps retain ISO 8601 offsets; calendar dates remain YYYY-MM-DD.',
    consistency: 'Paginated live read, not a database snapshot. Avoid editing on another device during export.',
    exclusions: ['Authentication credentials', 'AI chat caches', 'Raw food image/analysis payloads', 'Derived PRs (recomputable from sets)', 'Other devices\' unsynced data'],
    localData: 'Browser-only pending records are separate from server CSVs; they are not asserted to be synced.',
    files: {},
  };
  for (const spec of EXPORT_TABLES) {
    if (!Array.isArray(tables[spec.name])) throw new Error(`Missing export table: ${spec.name}`);
    const name = `${spec.name}.csv`;
    files[name] = toCsv(spec.columns.split(','), tables[spec.name]);
    manifest.files[name] = { records: tables[spec.name].length, columns: spec.columns.split(',') };
  }
  for (const [name, file] of Object.entries(localFiles)) {
    files[name] = toCsv(file.columns, file.rows);
    manifest.files[name] = { records: file.rows.length, columns: file.columns };
  }
  files['manifest.json'] = JSON.stringify(manifest, null, 2);
  return files;
}
