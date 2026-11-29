import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Apple, Camera, ChevronRight, ClipboardList, ImagePlus, Loader2, Pencil, RotateCcw, Save, ScanLine, TriangleAlert, X,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { getFreshAccessToken } from '../lib/api';
import { supabase } from '../lib/supabase';
import ConfirmSheet from './ConfirmSheet';
import DomainLinks from './DomainLinks';
import { addLocalDays, groupMealsByDay, localDayKey, localDayStart, sumMeals, todayKey } from './analytics';
import { MAX_SOURCE_BYTES, RETRYABLE, capAnalysis, cappedAssumptions, prepareMealImage, rangeMidpoint, scanErrorCode, scanErrorMessage } from './foodScan';
import './dataExperiences.css';

const mealTypes = ['breakfast', 'lunch', 'dinner', 'snack'];
const parseMacro = (value) => {
  const text = String(value ?? '').trim();
  if (text === '') return 0;
  const n = Number(text);
  return Number.isFinite(n) ? n : NaN;
};
const blankEntry = () => ({
  name: '',
  meal_type: 'snack',
  logged_date: todayKey(),
  calories: '',
  protein_g: '',
  carbs_g: '',
  fat_g: '',
  fiber_g: '',
});
const WINDOW_DAYS = 14;
const targetColumns = 'calories,protein_g,carbs_g,fat_g,fiber_g,water_ml,source';
// Must outlive the server's own vision budget (parse-food caps a request at 15s) so a healthy
// slow scan is reported by the server rather than aborted here.
const SCAN_TIMEOUT_MS = 30_000;

// Posts to /api/parse-food directly so the stable error `code` survives.
async function requestFoodScan(imageUri, callerSignal) {
  let token;
  try {
    token = await getFreshAccessToken();
  } catch {
    throw Object.assign(new Error(scanErrorMessage('unauthorized')), { code: 'unauthorized' });
  }
  let response;
  const postScan = async (bearer) => {
    const timeoutSignal = AbortSignal.timeout(SCAN_TIMEOUT_MS);
    const signal = callerSignal && typeof AbortSignal.any === 'function'
      ? AbortSignal.any([callerSignal, timeoutSignal])
      : timeoutSignal;
    try {
      return await fetch('/api/parse-food', {
        method: 'POST',
        signal,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${bearer}` },
        body: JSON.stringify({ imageUri }),
      });
    } catch (cause) {
      if (callerSignal?.aborted) {
        throw Object.assign(new Error('Scan cancelled.'), { code: 'aborted' });
      }
      const timedOut = cause?.name === 'AbortError' || timeoutSignal.aborted;
      throw Object.assign(new Error(scanErrorMessage(timedOut ? 'provider_timeout' : 'offline')), {
        code: timedOut ? 'provider_timeout' : 'offline',
      });
    }
  };
  response = await postScan(token);
  if (response.status === 401 && typeof supabase.auth.refreshSession === 'function') {
    const refreshed = await supabase.auth.refreshSession().catch(() => null);
    const nextToken = !refreshed?.error ? refreshed?.data?.session?.access_token : null;
    if (nextToken && nextToken !== token) {
      response = await postScan(nextToken);
    }
  }
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const code = scanErrorCode(response.status, body);
    throw Object.assign(new Error(scanErrorMessage(code, typeof body.error === 'string' ? body.error : '')), { code });
  }
  return body;
}

export default function NutritionExperience() {
  const { user } = useAuth();
  const userId = user?.id;
  const fileInput = useRef(null);
  const scanControllerRef = useRef(null);
  const savingRef = useRef(false);
  const [entries, setEntries] = useState([]);
  const [targets, setTargets] = useState(null);
  const [days, setDays] = useState(WINDOW_DAYS);
  const [hasOlder, setHasOlder] = useState(false);
  const [state, setState] = useState('loading');
  const [error, setError] = useState('');
  const [saveNotice, setSaveNotice] = useState('');
  const [image, setImage] = useState(null);
  const [preparing, setPreparing] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState(null);
  const [result, setResult] = useState(null);
  const [entry, setEntry] = useState(blankEntry);
  const [editingId, setEditingId] = useState(null);
  const [confirmDelete, setConfirmDelete] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => () => {
    scanControllerRef.current?.abort();
  }, []);

  const load = useCallback(async (windowDays = days) => {
    if (!userId) return;
    setError('');
    const since = addLocalDays(localDayStart(new Date()), -(windowDays - 1)).toISOString();
    const [entryResponse, targetResponse, olderResponse] = await Promise.all([
      supabase
        .from('food_entries')
        .select('id,logged_at,meal_type,name,calories,protein_g,carbs_g,fat_g,fiber_g,source,confidence,assumptions')
        .eq('user_id', userId)
        .gte('logged_at', since)
        .order('logged_at', { ascending: false })
        .limit(1000),
      supabase.from('nutrition_targets').select(targetColumns).eq('user_id', userId).maybeSingle(),
      supabase.from('food_entries').select('id', { count: 'exact', head: true }).eq('user_id', userId).lt('logged_at', since),
    ]);
    if (entryResponse.error || targetResponse.error) {
      setError(entryResponse.error?.message || targetResponse.error?.message || 'Nutrition records could not load.');
      setState('error');
      return;
    }
    setEntries(entryResponse.data || []);
    setTargets(targetResponse.data || null);
    setHasOlder((olderResponse.count || 0) > 0);
    setState('ready');
  }, [userId, days]);

  useEffect(() => {
    queueMicrotask(() => load(days));
  }, [load, days]);

  const groups = useMemo(() => groupMealsByDay(entries), [entries]);
  const today = todayKey();
  const todayEntries = useMemo(() => entries.filter((item) => localDayKey(item.logged_at) === today), [entries, today]);
  const totals = useMemo(() => sumMeals(todayEntries), [todayEntries]);

  const choose = async (file) => {
    if (!file) return;
    setError('');
    setSaveNotice('');
    setScanError(null);
    setResult(null);
    setEditingId(null);
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setScanError({ code: 'invalid_format', message: scanErrorMessage('invalid_format') });
      return;
    }
    if (file.size > MAX_SOURCE_BYTES) {
      setScanError({ code: 'image_too_large', message: scanErrorMessage('image_too_large') });
      return;
    }
    setPreparing(true);
    try {
      const prepared = await prepareMealImage(file);
      setImage(prepared.dataUri);
    } catch (cause) {
      const code = cause?.code === 'image_too_large' ? 'image_too_large' : 'image_corrupt';
      setScanError({ code, message: scanErrorMessage(code) });
    } finally {
      setPreparing(false);
    }
  };

  const clearImage = () => {
    setImage(null);
    setResult(null);
    setScanError(null);
  };

  const scan = async () => {
    if (!image || scanning) return;
    scanControllerRef.current?.abort();
    const controller = new AbortController();
    scanControllerRef.current = controller;
    setScanning(true);
    setScanError(null);
    setSaveNotice('');
    setResult(null);
    setEditingId(null);
    try {
      const response = await requestFoodScan(image, controller.signal);
      if (controller.signal.aborted) return;
      const macros = capAnalysis(response?.macros);
      if (!macros || !macros.detectedFoods.length || !macros.caloriesRange || !macros.proteinRange || !macros.carbsRange || !macros.fatRange) {
        throw Object.assign(new Error(scanErrorMessage('provider_malformed')), { code: 'provider_malformed' });
      }
      setResult({ macros, lowConfidence: Boolean(response.lowConfidence) || macros.confidence === 'Low' });
      setEntry({
        name: macros.detectedFoods.join(', ').slice(0, 200) || 'Scanned meal',
        meal_type: 'snack',
        logged_date: todayKey(),
        calories: String(rangeMidpoint(macros.caloriesRange)),
        protein_g: String(rangeMidpoint(macros.proteinRange)),
        carbs_g: String(rangeMidpoint(macros.carbsRange)),
        fat_g: String(rangeMidpoint(macros.fatRange)),
        fiber_g: macros.fiberRange ? String(rangeMidpoint(macros.fiberRange)) : '',
      });
    } catch (cause) {
      if (cause?.code !== 'aborted') {
        setScanError({ code: cause?.code || 'provider_error', message: cause?.message || scanErrorMessage('provider_error') });
      }
    } finally {
      if (scanControllerRef.current === controller) scanControllerRef.current = null;
      setScanning(false);
    }
  };

  const saveEntry = async (event) => {
    event?.preventDefault();
    if (!user?.id || saving || savingRef.current) return;
    const calories = parseMacro(entry.calories);
    const protein = parseMacro(entry.protein_g);
    const carbs = parseMacro(entry.carbs_g);
    const fat = parseMacro(entry.fat_g);
    const fiber = String(entry.fiber_g).trim() === '' ? null : parseMacro(entry.fiber_g);
    if (
      !entry.name.trim()
      || !Number.isFinite(calories) || calories < 0 || calories > 10000
      || !Number.isFinite(protein) || protein < 0 || protein > 1000
      || !Number.isFinite(carbs) || carbs < 0 || carbs > 2000
      || !Number.isFinite(fat) || fat < 0 || fat > 1000
      || (fiber !== null && (!Number.isFinite(fiber) || fiber < 0 || fiber > 200))
    ) {
      setError('Enter a meal name and valid numeric, non-negative macro values.');
      return;
    }
    savingRef.current = true;
    setSaving(true);
    setError('');
    setSaveNotice('');
    try {
      const currentToday = todayKey();
      const loggedAt = entry.logged_date && entry.logged_date !== currentToday
        ? localDayStart(entry.logged_date).toISOString()
        : new Date().toISOString();

      if (editingId) {
        const { error: updateError } = await supabase
          .from('food_entries')
          .update({
            meal_type: entry.meal_type,
            name: entry.name.trim().slice(0, 200),
            calories,
            protein_g: protein,
            carbs_g: carbs,
            fat_g: fat,
            fiber_g: fiber,
          })
          .eq('id', editingId)
          .eq('user_id', user.id);
        if (updateError) {
          setError(updateError.message || 'The meal could not be updated.');
          return;
        }
        setEditingId(null);
        setEntry(blankEntry());
        setSaveNotice('Meal updated.');
        await load();
        return;
      }

      const analysis = result ? capAnalysis(result.macros) : null;
      const record = {
        user_id: user.id,
        logged_at: loggedAt,
        meal_type: entry.meal_type,
        name: entry.name.trim().slice(0, 200),
        calories,
        protein_g: protein,
        carbs_g: carbs,
        fat_g: fat,
        fiber_g: fiber,
        source: analysis ? 'scan' : 'manual',
        confidence: analysis?.confidence || null,
        assumptions: analysis ? cappedAssumptions(analysis.assumptions) : [],
        analysis,
      };
      const { error: saveError } = await supabase.from('food_entries').insert(record);
      if (saveError) {
        setError(saveError.message || 'The meal could not be saved.');
        return;
      }
      setEntry(blankEntry());
      setResult(null);
      setImage(null);
      setScanError(null);
      setSaveNotice('Meal saved.');
      await load();
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const startEdit = (item) => {
    setError('');
    setSaveNotice('');
    setResult(null);
    setEditingId(item.id);
    setEntry({
      name: item.name || '',
      meal_type: mealTypes.includes(item.meal_type) ? item.meal_type : 'snack',
      logged_date: localDayKey(item.logged_at) || todayKey(),
      calories: String(item.calories ?? ''),
      protein_g: String(item.protein_g ?? ''),
      carbs_g: String(item.carbs_g ?? ''),
      fat_g: String(item.fat_g ?? ''),
      fiber_g: item.fiber_g != null ? String(item.fiber_g) : '',
    });
  };

  const cancelEdit = () => {
    setEditingId(null);
    setEntry(blankEntry());
    setError('');
  };

  const performRemove = async (target) => {
    if (!target || !user?.id) return;
    const { error: removeError } = await supabase.from('food_entries').delete().eq('id', target.id).eq('user_id', user.id);
    setConfirmDelete(null);
    if (removeError) {
      setError(removeError.message);
      return;
    }
    if (editingId === target.id) cancelEdit();
    await load();
  };

  const retryable = scanError && RETRYABLE.has(scanError.code) && image;

  return (
    <div className="experience nutrition-experience">
      <section className="nutrition-hero">
        <p className="eyebrow">Nutrition</p>
        <h1>Fuel the work.<br />Keep the nuance.</h1>
        <p>Meals are private account records. Photo results are editable estimates, never measurements.</p>
      </section>

      <DomainLinks
        label="Nutrition"
        title="Keep meals in context"
        items={[
          { onSelect: () => fileInput.current?.click(), icon: Camera, title: 'Food scanner', copy: 'Analyze a meal photo' },
          { to: '/nutritionist', icon: Apple, title: 'Nutritionist', copy: 'Ask real AI guidance' },
          { href: '#meal-log', icon: ClipboardList, title: 'Meal history', copy: `${entries.length} meals in the last ${days} days` },
        ]}
      />

      {state === 'loading' && <NutritionSkeleton />}
      {state === 'error' && (
        <section className="quiet-panel">
          <h2>Nutrition storage needs attention.</h2>
          <p>{error}</p>
          <button className="secondary-action" type="button" onClick={() => { setState('loading'); load(); }}>
            Retry
          </button>
        </section>
      )}

      {state === 'ready' && (
        <>
          <section className="nutrition-summary">
            <div>
              <p className="eyebrow">Today</p>
              {todayEntries.length ? (
                <>
                  <strong>{Math.round(totals.calories)}<small> kcal</small></strong>
                  <span>
                    {targets?.calories > 0
                      ? `${Math.max(0, Math.round(Number(targets.calories) - totals.calories))} kcal remaining`
                      : 'Set a target in Body metrics'}
                  </span>
                </>
              ) : (
                <>
                  <strong className="is-empty">No meals logged today</strong>
                  <span>{targets?.calories > 0 ? `Target ${Math.round(targets.calories)} kcal` : 'Set a target in Body metrics'}</span>
                </>
              )}
            </div>
            <MacroRing label="Protein" value={totals.protein_g} target={targets?.protein_g} />
            <MacroRing label="Carbs" value={totals.carbs_g} target={targets?.carbs_g} />
            <MacroRing label="Fat" value={totals.fat_g} target={targets?.fat_g} />
          </section>

          <section className={`scanner-stage ${image ? 'has-image' : ''} ${scanning ? 'is-scanning' : ''}`}>
            <div className="scanner-lens">
              {image ? (
                <img src={image} alt="Selected meal for nutrition analysis" />
              ) : (
                <div className="scanner-empty">
                  <span className="scanner-reticle"><ScanLine size={33} /></span>
                  <h2>Point. Scan. Understand.</h2>
                  <p>{preparing ? 'Preparing photo…' : 'Select a food photo for an authenticated visual estimate.'}</p>
                </div>
              )}
              <span className="scan-corner top-left" />
              <span className="scan-corner top-right" />
              <span className="scan-corner bottom-left" />
              <span className="scan-corner bottom-right" />
              {scanning && (
                <>
                  <span className="scan-beam" />
                  <div className="scan-processing" role="status">
                    <Loader2 className="animate-spin" size={16} aria-hidden="true" /> Reading the plate…
                  </div>
                </>
              )}
            </div>
            {image && (
              <button type="button" className="scan-remove" onClick={clearImage} aria-label="Remove selected meal photo">
                <X size={18} />
              </button>
            )}
          </section>

          <div className="scan-actions">
            <button
              type="button"
              className="secondary-action"
              onClick={() => fileInput.current?.click()}
              disabled={preparing}
            >
              <ImagePlus size={17} /> {image ? 'Choose another photo' : 'Choose meal photo'}
            </button>
            <button type="button" className="primary-action" disabled={!image || scanning || preparing} onClick={scan}>
              {scanning ? <><Loader2 className="animate-spin" size={17} /> Analyzing…</> : <><Camera size={17} /> Scan meal</>}
            </button>
          </div>

          <input
            ref={fileInput}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            hidden
            onChange={(event) => {
              choose(event.target.files?.[0]);
              event.target.value = '';
            }}
          />

          {scanError && (
            <div className="inline-state is-error scan-error" role="alert">
              <span>{scanError.message}</span>
              {retryable && (
                <button type="button" className="text-action" onClick={scan} disabled={scanning}>
                  <RotateCcw size={14} /> Try again
                </button>
              )}
            </div>
          )}

          {result && (
            <FoodEstimate
              analysis={result.macros}
              lowConfidence={result.lowConfidence}
              onClear={() => setResult(null)}
            />
          )}

          {error && <div className="inline-state is-error" role="alert">{error}</div>}
          {saveNotice && !error && <div className="inline-state" role="status">{saveNotice}</div>}

          <MealEditor
            entry={entry}
            setEntry={setEntry}
            analysis={result?.macros}
            editingId={editingId}
            onCancelEdit={cancelEdit}
            saving={saving}
            onSave={saveEntry}
            today={today}
          />

          <section id="meal-log" className="meal-journal">
            <div className="section-heading">
              <div>
                <p className="eyebrow">Meal history</p>
                <h2>Your logged meals</h2>
              </div>
              <Link to="/nutritionist">Ask Nutritionist <ChevronRight size={14} /></Link>
            </div>
            {groups.length ? (
              groups.map((group) => (
                <div className="journal-day" key={group.day}>
                  <header>
                    <strong>
                      {group.day === today
                        ? 'Today'
                        : localDayStart(group.day).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}
                    </strong>
                    <DayTotals totals={group.totals} targets={targets} />
                  </header>
                  {group.meals.map((item) => (
                    <article key={item.id}>
                      <span>{item.meal_type}</span>
                      <div>
                        <strong>{item.name}</strong>
                        <small>
                          {new Date(item.logged_at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}
                          {' · '}
                          {Math.round(item.calories)} kcal · P {Math.round(item.protein_g)}g · C {Math.round(item.carbs_g)}g · F {Math.round(item.fat_g)}g
                          {item.source === 'scan'
                            ? ` · scan estimate${item.confidence ? ` (${item.confidence.toLowerCase()} confidence)` : ''}`
                            : ''}
                        </small>
                      </div>
                      <div className="meal-journal-actions">
                        <button type="button" onClick={() => startEdit(item)} aria-label={`Edit ${item.name}`}>
                          <Pencil size={14} />
                        </button>
                        <button type="button" className="is-danger" onClick={() => setConfirmDelete(item)} aria-label={`Delete ${item.name}`}>
                          <X size={15} />
                        </button>
                      </div>
                    </article>
                  ))}
                </div>
              ))
            ) : (
              <p className="quiet-state">No meals in the last {days} days. Log a meal or save a food scan to begin your private nutrition history.</p>
            )}
            {hasOlder && (
              <button type="button" className="secondary-action journal-more" onClick={() => setDays((current) => current + WINDOW_DAYS)}>
                Show earlier days
              </button>
            )}
          </section>
        </>
      )}

      {confirmDelete && (
        <ConfirmSheet
          danger
          title="Delete this meal?"
          body={`${confirmDelete.name} (${Math.round(confirmDelete.calories)} kcal) will be removed from your nutrition journal.`}
          confirmLabel="Delete meal"
          onConfirm={() => performRemove(confirmDelete)}
          onCancel={() => setConfirmDelete(null)}
        />
      )}
    </div>
  );
}

function DayTotals({ totals, targets }) {
  const cell = (label, value, target, unit) => (
    <span key={label}>{label} {Math.round(value)}{target > 0 ? `/${Math.round(target)}` : ''}{unit}</span>
  );
  return (
    <small className="day-totals">
      {cell('kcal', totals.calories, targets?.calories, '')}
      {cell('P', totals.protein_g, targets?.protein_g, 'g')}
      {cell('C', totals.carbs_g, targets?.carbs_g, 'g')}
      {cell('F', totals.fat_g, targets?.fat_g, 'g')}
      {(totals.fiber_g > 0 || targets?.fiber_g > 0) && cell('Fiber', totals.fiber_g, targets?.fiber_g, 'g')}
    </small>
  );
}

function MacroRing({ label, value, target }) {
  const percent = target ? Math.min(100, Math.round((value / Number(target)) * 100)) : 0;
  return (
    <div className="nutrition-macro">
      <span style={{ '--macro-progress': `${percent}%` }}><i>{Math.round(value)}g</i></span>
      <strong>{label}</strong>
      <small>{target ? `${Math.max(0, Number(target) - value).toFixed(0)}g left` : 'No target'}</small>
    </div>
  );
}

function FoodEstimate({ analysis, lowConfidence, onClear }) {
  return (
    <section className="food-result">
      <div className="food-result-head">
        <div>
          <p className="eyebrow">Visual estimate</p>
          <h2>{analysis.detectedFoods?.join(', ') || 'Meal analysis'}</h2>
        </div>
        <span className={`confidence ${String(analysis.confidence || '').toLowerCase()}`}>
          {analysis.confidence || 'Unknown'} confidence
        </span>
      </div>
      {lowConfidence && (
        <div className="low-confidence" role="alert">
          <TriangleAlert size={16} />
          <span>Low confidence: this photo was hard to read. Treat the ranges as a rough guess and correct every value before saving.</span>
        </div>
      )}
      {analysis.items?.length ? (
        <div className="food-item-breakdown" aria-label="Estimated food portions">
          {analysis.items.map((item, index) => (
            <article key={`${item.name}-${index}`}>
              <div>
                <strong>{item.name}</strong>
                <small>Estimated {item.estimatedPortion}</small>
              </div>
              <span>~{item.caloriesRange} kcal</span>
            </article>
          ))}
        </div>
      ) : null}
      <div className="macro-grid">
        {[
          ['Calories', analysis.caloriesRange, 'kcal'],
          ['Protein', analysis.proteinRange, 'g'],
          ['Carbs', analysis.carbsRange, 'g'],
          ['Fat', analysis.fatRange, 'g'],
        ].map(([label, value, unit]) => (
          <div key={label}>
            <span>{label} (estimate)</span>
            <strong>{value}<small> {unit}</small></strong>
          </div>
        ))}
      </div>
      {analysis.assumptions?.length ? (
        <div className="assumptions">
          <strong>Assumptions</strong>
          <p>{analysis.assumptions.join(' · ')}</p>
        </div>
      ) : null}
      {analysis.followUpQuestion && (
        <div className="follow-up">
          <ScanLine size={16} />
          <span>{analysis.followUpQuestion}</span>
        </div>
      )}
      <p className="scanner-disclosure">
        These are estimated ranges, not measurements. The form below is prefilled with each range&apos;s midpoint. Nothing counts toward today&apos;s totals until you save it, and the photo itself is never stored.
      </p>
      {onClear && (
        <button type="button" className="text-action" onClick={onClear}>Clear scan attachment</button>
      )}
    </section>
  );
}

function MealEditor({ entry, setEntry, analysis, editingId, onCancelEdit, saving, onSave, today }) {
  const update = (field, value) => setEntry((current) => ({ ...current, [field]: value }));
  return (
    <form className="meal-editor" onSubmit={onSave}>
      <div className="section-heading">
        <div>
          <p className="eyebrow">{editingId ? 'Edit meal' : analysis ? 'Review before saving' : 'Manual meal'}</p>
          <h2>{editingId ? 'Update your saved meal.' : analysis ? 'Make the estimate yours.' : 'Log what you ate.'}</h2>
        </div>
        {editingId && (
          <button type="button" className="text-action" onClick={onCancelEdit}>Cancel edit</button>
        )}
      </div>
      <div className="meal-editor-top">
        <label>
          Meal name
          <input
            required
            maxLength={200}
            value={entry.name}
            onChange={(event) => update('name', event.target.value)}
            placeholder="e.g. Greek yogurt bowl"
          />
        </label>
        <label>
          Meal type
          <select value={entry.meal_type} onChange={(event) => update('meal_type', event.target.value)}>
            {mealTypes.map((value) => <option value={value} key={value}>{value}</option>)}
          </select>
        </label>
      </div>
      {!editingId && (
        <label>
          Meal date
          <input
            type="date"
            aria-label="Meal date"
            max={today}
            value={entry.logged_date || today}
            onChange={(event) => update('logged_date', event.target.value)}
          />
        </label>
      )}
      <div className="meal-macro-inputs">
        {[
          ['calories', 'Calories'],
          ['protein_g', 'Protein g'],
          ['carbs_g', 'Carbs g'],
          ['fat_g', 'Fat g'],
          ['fiber_g', 'Fiber g (optional)'],
        ].map(([field, label]) => (
          <label key={field}>
            {label}
            <input
              inputMode="decimal"
              value={entry[field]}
              onChange={(event) => update(field, event.target.value)}
              placeholder={field === 'fiber_g' ? '—' : '0'}
            />
          </label>
        ))}
      </div>
      <div className="meal-save-bar">
        <button className="primary-action" type="submit" disabled={saving}>
          <Save size={16} />
          {saving ? 'Saving meal…' : editingId ? 'Update meal' : analysis ? 'Save corrected meal' : 'Save meal'}
        </button>
      </div>
    </form>
  );
}

function NutritionSkeleton() {
  return (
    <div className="skeleton-stack" aria-label="Loading nutrition records">
      <div className="skeleton hero" /><div className="skeleton short" /><div className="skeleton row" />
    </div>
  );
}
