import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { supabase } from '../lib/supabase';
import { getExerciseCatalog } from './trainingData';
import { IMPORT_LIMITS, parseWorkoutCsv } from '../../shared/workoutCsvImport.js';
import { previewImport, commitImport } from './importWorkouts.js';
import './dataImport.css';

export default function DataImportPanel() {
  const { user } = useAuth();
  const enabled = import.meta.env.VITE_ENABLE_CSV_IMPORT === 'true';
  if (!enabled) return <section className="settings-section data-import" aria-labelledby="csv-import-heading">
    <p className="eyebrow">Data portability</p><h2 id="csv-import-heading">Import workout history</h2>
    <p>CSV preview is ready, but safe account import is temporarily unavailable while the insert-only database boundary completes isolated security and concurrency verification.</p>
    <p className="settings-note">Keep your original Strong or Hevy export. Export my data remains available above; no import writes are attempted while this feature is disabled.</p>
  </section>;
  return <ImportForm key={user?.id || 'signed-out'} userId={user?.id} />;
}

function ImportForm({ userId }) {
  const [file, setFile] = useState(null);
  const [offset, setOffset] = useState('');
  const [unit, setUnit] = useState('');
  const [setType, setSetType] = useState('');
  const [parsed, setParsed] = useState(null);
  const [catalog, setCatalog] = useState([]);
  const [mappings, setMappings] = useState({});
  const [preview, setPreview] = useState(null);
  const [confirmed, setConfirmed] = useState(false);
  const [result, setResult] = useState(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [page, setPage] = useState(0);
  const active = useRef(null);
  useEffect(() => () => active.current?.abort(), []);
  const reset = () => { setParsed(null); setPreview(null); setConfirmed(false); setResult(null); setMessage(''); setPage(0); };
  const run = async (action) => {
    if (active.current) return;
    const controller = new AbortController(); active.current = controller; setBusy(true); setMessage('');
    try { await action(controller.signal); }
    catch (error) { if (!controller.signal.aborted) setMessage(error.message || 'Could not complete this step. Please retry.'); }
    finally { if (active.current === controller) { active.current = null; setBusy(false); } }
  };
  const parse = () => run(async signal => {
    reset();
    if (!file || !/\.csv$/i.test(file.name) || file.size > IMPORT_LIMITS.bytes) throw new Error('Choose a CSV file of at most 5 MB.');
    if (offset === '') throw new Error('Enter the source UTC offset before parsing.');
    const text = await file.text(); signal.throwIfAborted();
    const next = parseWorkoutCsv(text, { offsetMinutes: Number(offset), strongUnit: unit, unknownSetType: setType });
    const items = await getExerciseCatalog('', { signal: AbortSignal.any([signal, AbortSignal.timeout(30000)]) }); signal.throwIfAborted();
    setCatalog(items); setParsed(next);
    // Only exact, unique names are suggested. Aliases and fuzzy matches require review.
    setMappings(Object.fromEntries([...new Set(next.workouts.flatMap(w => w.exercises.map(e => e.name)))].map(name => {
      const matches = items.filter(item => item.name === name);
      return [name, matches.length === 1 ? matches[0].id : ''];
    })));
  });
  const review = () => run(async signal => {
    const next = await previewImport(supabase, userId, parsed, mappings, catalog, AbortSignal.any([signal, AbortSignal.timeout(60000)]));
    signal.throwIfAborted(); setPreview(next); setConfirmed(false); setResult(null);
  });
  const commit = () => run(async signal => {
    const next = await commitImport(supabase, userId, preview, { confirmed, signal, onProgress: value => setResult(value) });
    setResult(next); setConfirmed(false);
  });
  const names = [...new Set(parsed?.workouts.flatMap(w => w.exercises.map(e => e.name)) || [])];
  return <section className="settings-section data-import" aria-labelledby="csv-import-heading">
    <p className="eyebrow">Data portability</p><h2 id="csv-import-heading">Import workout history</h2>
    <p>Bring an English Strong or Hevy CSV. Parsing stays on this device. Nothing is saved until you review and confirm.</p>
    <p className="settings-note">Strength sets only. Keep your original export. WTP backup ZIP restoration and native offline import are not supported by this flow.</p>
    <fieldset disabled={busy}><legend>1. Choose your source</legend>
      <label>Workout CSV<input type="file" accept=".csv,text/csv" onChange={e => { setFile(e.target.files?.[0] || null); reset(); }} /></label>
      <label>Source UTC offset in minutes<input type="number" min="-720" max="840" step="1" placeholder="e.g. 330 for India, 0 for UTC" value={offset} onChange={e => { setOffset(e.target.value); reset(); }} /></label>
      <p className="settings-note">Use the offset at the time of the workouts, not today. Separate files for different daylight-saving offsets. Dates are shown in UTC for review.</p>
      <label>Legacy Strong weight units<select value={unit} onChange={e => { setUnit(e.target.value); reset(); }}><option value="">Select if importing legacy Strong</option><option value="kg">Kilograms</option><option value="lb">Pounds → kilograms</option></select></label>
      <label>Strong unspecified set types<select value={setType} onChange={e => { setSetType(e.target.value); reset(); }}><option value="">Choose how analytics should count these</option><option value="working">Count as working sets</option><option value="warmup">Exclude as warm-up sets</option></select></label>
      <button type="button" className="primary-action" disabled={!file || !userId} onClick={parse}>Parse file</button>
    </fieldset>
    {parsed && <><h3>2. Review {parsed.source}</h3>
      <p>{parsed.workouts.length} valid workouts · {parsed.workouts.reduce((n, w) => n + w.exercises.length, 0)} exercise entries · {parsed.workouts.reduce((n, w) => n + w.exercises.reduce((sum, e) => sum + e.sets.length, 0), 0)} sets · source {parsed.unit} → stored kg</p>
      {parsed.workouts.length > 0 && <p>Date range (UTC): {parsed.workouts.map(w => w.date).sort()[0]} to {parsed.workouts.map(w => w.date).sort().at(-1)}</p>}
      <p>{parsed.blockedWorkouts} blocked workouts. No rows in those workouts will be saved.</p>
      <details><summary>Field mappings and limitations</summary><p>Workout title → session name; source date + selected UTC offset → timestamp; exercise → reviewed catalogue identity; set order, reps, weight → completed sets. Original exercise names, set types and fractional RPE are preserved in notes. Superset labels remain notes, not linked groups.</p><ul>{parsed.warnings.map(w => <li key={w}>{w}</li>)}</ul><p>Detected columns: {parsed.headers.join(', ')}</p></details>
      {parsed.errors.length > 0 && <details open><summary>{parsed.errors.length} invalid rows</summary><ul>{parsed.errors.slice(0, 100).map(e => <li key={e.row}>Row {e.row}: {e.message}</li>)}</ul>{parsed.errors.length > 100 && <p>Showing the first 100 errors. Correct the source and parse again.</p>}</details>}
      <fieldset disabled={busy || Boolean(preview)}><legend>Exercise mappings</legend>{names.map(name => <label key={name}>{name}<select value={mappings[name] || ''} onChange={e => setMappings(previous => ({ ...previous, [name]: e.target.value }))}><option value="">Choose the matching movement</option>{catalog.map(ex => <option key={ex.id} value={ex.id}>{ex.name}</option>)}</select></label>)}</fieldset>
      <details><summary>Review workout records ({parsed.workouts.length})</summary><div className="import-records">{parsed.workouts.slice(page * 20, page * 20 + 20).map(w => <article key={w.key}><h4>{w.name || 'Unnamed workout'}</h4><p>{w.date} · {w.minutes == null ? 'Duration not supplied' : `${w.minutes} min`}</p><p>{w.notes}</p>{w.exercises.map((e, i) => <div key={i}><strong>{e.name}</strong><ul>{e.sets.map(s => <li key={s.set_number}>Set {s.set_number}: {s.weight_kg.toLocaleString(undefined, { maximumFractionDigits: 4 })} kg × {s.reps}{s.is_warmup ? ' · warm-up' : ''}{s.rpe != null ? ` · RPE ${s.rpe}` : ''}<small>{s.notes}</small></li>)}</ul></div>)}</article>)}</div>{parsed.workouts.length > 20 && <div><button type="button" disabled={page === 0} onClick={() => setPage(p => p - 1)}>Previous records</button><span>Page {page + 1} of {Math.ceil(parsed.workouts.length / 20)}</span><button type="button" disabled={(page + 1) * 20 >= parsed.workouts.length} onClick={() => setPage(p => p + 1)}>Next records</button></div>}</details>
      {!preview && <button type="button" className="primary-action" onClick={review} disabled={busy || !parsed.workouts.length || names.some(name => !mappings[name])}>Check duplicates & review</button>}
    </>}
    {preview && <><h3>3. Confirm import</h3><p>{preview.graphs.length} unique workouts; {preview.existing.length} already imported. Identical imports are skipped. Existing workouts are never replaced. Manually logged equivalents are not detected; cancel if you have already logged these workouts.</p>
      <p>Each workout is atomic, not the entire file. Stopping leaves acknowledged workouts saved. Retry the same source/options safely after a connection failure.</p>
      <label className="import-confirm"><input type="checkbox" checked={confirmed} disabled={busy} onChange={e => setConfirmed(e.target.checked)} />I reviewed the mappings, blocked rows and limitations. Import valid workouts and skip identical imports.</label>
      <button type="button" className="primary-action" disabled={!confirmed || busy} onClick={commit}>Confirm import</button>
      <button type="button" className="text-action" disabled={busy} onClick={() => { setPreview(null); setConfirmed(false); }}>Back to mappings</button>
    </>}
    {busy && <p role="status">Processing… <button type="button" className="text-action" onClick={() => { active.current?.abort(); setMessage('Stopping. Any in-flight workout will finish atomically; no further workouts will start.'); }}>Stop</button></p>}
    {result && <div role="status"><p>{result.imported} imported · {result.skipped} skipped · {result.failed} rejected · {result.uncertain} awaiting verification · {result.remaining} not attempted</p>{result.cancelled && <p>Import stopped.</p>}{result.errors.map((error, i) => <p key={i}>{error}</p>)}<Link to="/history">Open workout history</Link></div>}
    {message && <p role="alert">{message}</p>}
    {parsed && !busy && <button type="button" className="text-action" onClick={reset}>Cancel preview</button>}
  </section>;
}
