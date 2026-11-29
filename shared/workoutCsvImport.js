/** Conservative, versioned competitor import. Files never leave this browser. */
export const IMPORT_LIMITS = { bytes: 5 * 1024 * 1024, rows: 20000, cell: 8000, workouts: 1000 };

export function readCsv(text, delimiter = ',') {
  if (typeof text !== 'string' || new TextEncoder().encode(text).length > IMPORT_LIMITS.bytes) throw new Error('CSV must be at most 5 MB.');
  if (text.includes('\0') || text.includes('\uFFFD')) throw new Error('Use a valid UTF-8 CSV file.');
  text = text.replace(/^\uFEFF/, '');
  const rows = []; let row = []; let cell = ''; let mode = 'start';
  const endCell = () => { row.push(cell); cell = ''; mode = 'start'; if (row.length > 60) throw new Error('Too many columns.'); };
  const endRow = () => { endCell(); if (row.some(value => value !== '')) rows.push(row); row = []; if (rows.length > IMPORT_LIMITS.rows + 1) throw new Error('CSV exceeds 20,000 rows.'); };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (mode === 'quoted') {
      if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else mode = 'closed'; }
      else cell += c;
    } else if (c === delimiter) endCell();
    else if (c === '\r' || c === '\n') { if (c === '\r' && text[i + 1] === '\n') i++; endRow(); }
    else if (mode === 'closed') throw new Error('Malformed CSV: characters after a closing quote.');
    else if (c === '"') { if (mode !== 'start') throw new Error('Malformed CSV quote.'); mode = 'quoted'; }
    else { cell += c; mode = 'plain'; }
    if (cell.length > IMPORT_LIMITS.cell) throw new Error('CSV field exceeds 8,000 characters.');
  }
  if (mode === 'quoted') throw new Error('Malformed CSV: unclosed quote.');
  if (cell || row.length || mode === 'closed') endRow();
  if (rows.length < 2) throw new Error('CSV has no workout rows.');
  const headers = rows.shift();
  if (new Set(headers).size !== headers.length) throw new Error('Duplicate CSV headers.');
  return { headers, rows };
}

const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export function importDate(value, offset) {
  // Offset is explicit, never inferred from the importing computer's timezone.
  if (!Number.isInteger(offset) || offset < -720 || offset > 840) throw new Error('Choose the source UTC offset (minutes east of UTC). Split files spanning daylight-saving changes.');
  let m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?$/.exec(value);
  if (!m) {
    const named = /^(\d{1,2}) ([A-Z][a-z]{2}) (\d{4}), (\d{2}):(\d{2})$/.exec(value);
    if (named && months.includes(named[2])) m = ['', named[3], String(months.indexOf(named[2]) + 1), named[1], named[4], named[5], '0'];
  }
  if (!m) throw new Error('Unsupported date. Use YYYY-MM-DD HH:mm:ss or English Hevy dates.');
  const [y, mo, d, h, mi, s] = m.slice(1).map(v => Number(v || 0));
  const date = new Date(Date.UTC(y, mo - 1, d, h, mi, s));
  if (y < 1900 || y > 2100 || date.getUTCFullYear() !== y || date.getUTCMonth() !== mo - 1 || date.getUTCDate() !== d || h > 23 || mi > 59 || s > 59) throw new Error('Invalid calendar date.');
  return new Date(date.getTime() - offset * 60000).toISOString();
}
const number = (value, label, min, max, integer = false) => {
  if (!/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(value ?? '')) throw new Error(`${label} is missing or invalid; missing values are not zero.`);
  const n = Number(value);
  if (!Number.isFinite(n) || n < min || n > max || (integer && !Number.isInteger(n))) throw new Error(`${label} is outside the supported range.`);
  return n;
};
function duration(value, numericSeconds) {
  if (!value) return null;
  if (numericSeconds || /^\d+$/.test(value)) return number(value, 'Duration seconds', 0, 86400) / 60;
  const m = /^(?:(\d+)h\s*)?(?:(\d+)m\s*)?(?:(\d+)s)?$/.exec(value);
  if (!m || !m.slice(1).some(Boolean)) throw new Error('Unsupported workout duration.');
  const minutes = Number(m[1] || 0) * 60 + Number(m[2] || 0) + Number(m[3] || 0) / 60;
  if (minutes > 1440) throw new Error('Workout exceeds 24 hours.');
  return minutes;
}
const bounded = (value, limit, label) => { if (value.length > limit) throw new Error(`${label} is too long to preserve.`); return value; };
// eslint-disable-next-line no-control-regex
const stripBidiAndControls = (value) => String(value ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u2064]/g, '');

const STRONG_SET_CODES = { W: 'warmup', D: 'dropset', F: 'failure' };

export function parseWorkoutCsv(text, { offsetMinutes, strongUnit, unknownSetType } = {}) {
  const headerLine = typeof text === 'string' ? text.split(/\r\n|\r|\n/, 1)[0] : '';
  const { headers, rows } = readCsv(text, headerLine.includes(';') ? ';' : ',');
  const hevy = headers.includes('start_time') && headers.includes('exercise_title');
  const modern = headers.includes('Workout #') && (headers.includes('Weight (kg)') || headers.includes('Weight (lbs)'));
  const strong = headers.includes('Date') && headers.includes('Exercise Name');
  if (!hevy && !strong) throw new Error('Unsupported format. Choose an English Strong or Hevy workout CSV, not a WTP backup ZIP or measurements export.');
  const weightHeader = hevy ? (headers.includes('weight_kg') ? 'weight_kg' : 'weight_lbs') : modern ? (headers.includes('Weight (kg)') ? 'Weight (kg)' : 'Weight (lbs)') : 'Weight';
  if (hevy && headers.includes('weight_kg') && headers.includes('weight_lbs')) throw new Error('Ambiguous weight columns.');
  if (modern && headers.includes('Weight (kg)') && headers.includes('Weight (lbs)')) throw new Error('Ambiguous weight columns.');
  const required = hevy ? ['title', 'start_time', 'end_time', 'exercise_title', 'set_index', 'set_type', weightHeader, 'reps'] : ['Date', 'Workout Name', 'Exercise Name', 'Set Order', weightHeader, 'Reps'];
  if (required.some(h => !headers.includes(h))) throw new Error(`Missing required headers: ${required.filter(h => !headers.includes(h)).join(', ')}`);
  const unit = hevy ? (weightHeader === 'weight_kg' ? 'kg' : 'lb') : modern ? (weightHeader === 'Weight (kg)' ? 'kg' : 'lb') : strongUnit;
  if (!['kg', 'lb'].includes(unit)) throw new Error('Strong does not label weight units. Select kg or lb from the source app.');
  if (strong && !['working', 'warmup'].includes(unknownSetType)) throw new Error('Strong has no set type. Explicitly choose how unspecified sets should be counted.');
  const known = new Set(hevy ? ['title','start_time','end_time','description','exercise_title','superset_id','exercise_notes','set_index','set_type','weight_kg','weight_lbs','reps','distance_km','distance_miles','duration_seconds','rpe'] : ['Workout #','Date','Workout Name','Duration','Duration (sec)','Workout Duration','Exercise Name','Set Order','Weight','Weight (kg)','Weight (lbs)','Reps','RPE','Distance','Distance (meters)','Distance (miles)','Seconds','Notes','Workout Notes']);
  const warnings = ['Durations are rounded to whole minutes by the destination.', 'No PR, RIR or missing weight is invented. Timed/distance sets are not supported.', 'Duplicate matching covers identical normalized imports, not pre-existing manually logged sessions.'];
  if (strong) warnings.push(`Unspecified Strong set types will count as ${unknownSetType} sets, as you selected; original status is recorded in notes.`);
  const extra = headers.filter(h => !known.has(h));
  if (extra.length) throw new Error(`Unsupported columns: ${extra.join(', ')}. Remove them only after preserving the original file.`);
  const groups = new Map(); const errors = [];
  const orderTrack = new WeakMap();
  rows.forEach((cells, index) => {
    const rowNumber = index + 2;
    const r = Object.fromEntries(headers.map((h, i) => [h, cells[i] ?? '']));
    const key = JSON.stringify(hevy ? [r.title, r.start_time, r.end_time] : [r['Workout #'] || '', r['Workout Name'], r.Date]);
    if (!groups.has(key)) groups.set(key, { key, sourceId: modern ? r['Workout #'] : null, exercises: [], invalid: false, rows: [] });
    const g = groups.get(key); g.rows.push(rowNumber);
    try {
      if (cells.length !== headers.length) throw new Error('Column count differs from header.');
      const name = bounded(stripBidiAndControls(hevy ? r.title : r['Workout Name']), 80, 'Workout name');
      const date = importDate(hevy ? r.start_time : r.Date, offsetMinutes);
      const notes = stripBidiAndControls(hevy ? r.description || '' : r['Workout Notes'] || '');
      let minutes = hevy ? (Date.parse(importDate(r.end_time, offsetMinutes)) - Date.parse(date)) / 60000 : duration(r['Duration (sec)'] || r.Duration || r['Workout Duration'], modern);
      if (minutes != null && (minutes < 0 || minutes > 1440)) throw new Error('Invalid workout duration.');
      minutes = minutes == null ? null : Math.round(minutes);
      const sessionFields = JSON.stringify([name, date, notes, minutes]);
      if (g.sessionFields && g.sessionFields !== sessionFields) throw new Error('Inconsistent workout metadata.');
      Object.assign(g, { name, date, notes: bounded(notes, 3700, 'Workout notes'), minutes, sessionFields });
      const exerciseName = bounded(stripBidiAndControls(hevy ? r.exercise_title : r['Exercise Name']), 200, 'Exercise name');
      if (!exerciseName.trim()) throw new Error('Exercise name is required.');
      if (modern && r['Set Order'] === 'Rest Timer') {
        warnings.push(`Row ${rowNumber}: rest timer metadata is not imported; no workout set was removed.`); return;
      }
      for (const field of hevy ? ['distance_km','distance_miles','duration_seconds'] : ['Distance','Distance (meters)','Distance (miles)','Seconds']) {
        if (r[field] && number(r[field], field, 0, 1e9) !== 0) throw new Error('Timed/distance sets cannot be represented. This whole workout is blocked.');
      }
      const rawWeight = String(r[weightHeader] ?? '').trim();
      const weightValue = hevy && rawWeight === '' ? 0 : number(r[weightHeader], 'Weight', 0, unit === 'kg' ? 1000 : 2204.62262185);
      const weight = weightValue * (unit === 'lb' ? 0.45359237 : 1);
      const reps = number(hevy ? r.reps : r.Reps, 'Reps', 1, 500, true);
      const rawStrongOrder = !hevy ? String(r['Set Order'] ?? '').trim().toUpperCase() : '';
      const strongCodeType = !hevy ? STRONG_SET_CODES[rawStrongOrder] || null : null;
      let ex = g.exercises.at(-1);
      if (!ex || ex.name !== exerciseName) {
        ex = { name: exerciseName, sets: [] };
        g.exercises.push(ex);
        orderTrack.set(ex, { seenOrders: new Set(), lastNumericOrder: 0 });
      }
      const tracker = orderTrack.get(ex);
      let order;
      if (strongCodeType) {
        order = (ex.sets.at(-1)?.set_number ?? 0) + 1;
      } else {
        const parsedOrder = number(hevy ? r.set_index : r['Set Order'], 'Set order', hevy ? 0 : 1, 100, true) + (hevy ? 1 : 0);
        if (tracker.seenOrders.has(parsedOrder)) {
          throw new Error('Repeated set order: possible duplicate or ambiguous same-time workout. Split the source file before importing.');
        }
        if (parsedOrder <= tracker.lastNumericOrder) {
          throw new Error('Set order is not increasing.');
        }
        tracker.seenOrders.add(parsedOrder);
        tracker.lastNumericOrder = parsedOrder;
        order = Math.max((ex.sets.at(-1)?.set_number ?? 0) + 1, parsedOrder);
      }
      const setType = hevy ? r.set_type || 'normal' : (strongCodeType || 'unspecified');
      if (!['normal','warmup','dropset','failure','unspecified'].includes(setType)) throw new Error('Unknown set type.');
      const rawRpe = hevy ? r.rpe : r.RPE;
      const rpe = rawRpe ? number(rawRpe, 'RPE', 1, 10) : null;
      const metaLines = [
        `Source set type: ${setType}`,
        hevy && r.superset_id ? `Source superset: ${stripBidiAndControls(r.superset_id)}` : '',
        rpe != null && !Number.isInteger(rpe) ? `Source RPE: ${rpe}` : '',
      ].filter(Boolean);
      const metaText = metaLines.join('\n');
      const rawSetNote = stripBidiAndControls(hevy ? r.exercise_notes : r.Notes).trim();
      const maxNoteRoom = Math.max(0, 500 - metaText.length - 1);
      if (rawSetNote.length > maxNoteRoom) {
        warnings.push(`Row ${rowNumber}: set note exceeded 500 characters with metadata and was truncated.`);
      }
      const trimmedSetNote = rawSetNote && maxNoteRoom > 0 ? rawSetNote.slice(0, maxNoteRoom) : '';
      const note = [trimmedSetNote, metaText].filter(Boolean).join('\n');
      const set = { set_number: order, weight_kg: weight, reps, completed: true, rpe: Number.isInteger(rpe) ? rpe : null, rir: null, is_warmup: setType === 'warmup' || (setType === 'unspecified' && unknownSetType === 'warmup'), notes: bounded(note, 500, 'Set notes') };
      if (ex.sets.some(s => s.set_number === order)) throw new Error('Repeated set order: possible duplicate or ambiguous same-time workout. Split the source file before importing.');
      if (ex.sets.length && order <= ex.sets.at(-1).set_number) throw new Error('Set order is not increasing.');
      ex.sets.push(set);
      if (g.exercises.length > 50 || ex.sets.length > 100 || g.exercises.reduce((n, e) => n + e.sets.length, 0) > 2000) throw new Error('Workout exceeds destination graph limits.');
    } catch (error) { g.invalid = true; errors.push({ row: rowNumber, message: error.message }); }
  });
  if (groups.size > IMPORT_LIMITS.workouts) throw new Error('Split this file into at most 1,000 workouts.');
  const workouts = [...groups.values()].filter(g => !g.invalid && g.exercises.some(e => e.sets.length));
  if (new Set(workouts.flatMap(w => w.exercises.map(e => e.name))).size > 200) throw new Error('Split this file into at most 200 distinct exercise names for review.');
  return { version: 1, source: hevy ? 'Hevy' : modern ? 'Strong 6.2' : 'Strong legacy', unit, headers, workouts, errors, blockedWorkouts: [...groups.values()].filter(g => g.invalid || !g.exercises.length).length, warnings: [...new Set(warnings)], sourceRows: rows.length };
}

async function stableId(value) {
  if (!globalThis.crypto?.subtle) throw new Error('Safe import requires HTTPS or localhost for deterministic identifiers. Open a secure connection and retry.');
  const bytes = new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)));
  bytes[6] = (bytes[6] & 15) | 80; bytes[8] = (bytes[8] & 63) | 128;
  const hex = [...bytes.slice(0, 16)].map(v => v.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20)}`;
}

export async function mapImportGraphs(parsed, mappings, catalog, userId) {
  if (!userId || parsed.version !== 1) throw new Error('Sign in and prepare a new preview.');
  const graphs = []; const ids = new Set();
  for (const workout of parsed.workouts) {
    // Identity excludes catalogue choices: changing a mapping on retry must not create another session.
    const identity = JSON.stringify([1, userId, parsed.source, workout.sourceId, workout.name, workout.date, workout.minutes, workout.notes, workout.exercises]);
    const id = await stableId(identity);
    if (ids.has(id)) continue;
    ids.add(id);
    const exercises = [];
    for (const [i, ex] of workout.exercises.entries()) {
      const exerciseId = mappings[ex.name];
      if (!catalog.some(item => item.id === exerciseId)) throw new Error(`Map “${ex.name}” to an existing exercise before continuing.`);
      const exId = await stableId(`${id}/exercise/${i}`);
      const sets = await Promise.all(ex.sets.map(async (set, j) => ({ ...set, id: await stableId(`${exId}/set/${j}`) })));
      exercises.push({ id: exId, exercise_id: exerciseId, order_index: i, notes: `Imported exercise name: ${ex.name}`, rest_seconds: null, sets });
    }
    graphs.push({ id, date: workout.date, split_type: 'Imported', split_day: workout.name, notes: [`Imported from ${parsed.source}.`, workout.notes].filter(Boolean).join('\n'), duration_minutes: workout.minutes, is_finished: true, exercises });
  }
  return graphs;
}
