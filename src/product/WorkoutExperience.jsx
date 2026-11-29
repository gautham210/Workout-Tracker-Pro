import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  ArrowDown,
  ArrowUp,
  BookOpen,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock3,
  History,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  TimerReset,
  Trash2,
  Trophy,
  Upload,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import ExerciseVisual from './ExerciseVisual';
import ConfirmSheet from './ConfirmSheet';
import DomainLinks from './DomainLinks';
import Sheet from './Sheet';
import HoldButton from './react-bits/HoldButton';
import { detectSessionPRs } from './analytics';
import { fetchAllSessions } from './analyticsData';
import { kg } from './trainingData';
import { useExerciseCatalog, useIncrementalList } from './useExerciseCatalog';
import {
  blankSet,
  buildExercise,
  buildWorkoutGraph,
  clearDraft,
  hasLoggedSets,
  inferTitle,
  isValidCompletedSetInput,
  newId,
  readDraft,
  totalVolume,
  workingSetCount,
  writeDraft,
} from './workoutDraft';
import { enqueuePendingWorkout, getPendingWorkouts, isNetworkError, removePendingWorkout } from './pendingSync';
import { sendWorkoutGraph, syncPendingWorkouts } from './workoutSync';

const RPE_VALUES = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10'];
const RIR_VALUES = ['0', '1', '2', '3', '4', '5'];

function formatClock(seconds) {
  const safe = Math.max(0, seconds);
  return `${String(Math.floor(safe / 60)).padStart(2, '0')}:${String(safe % 60).padStart(2, '0')}`;
}

export default function WorkoutExperience() {
  const { user, profile } = useAuth();
  const userId = user?.id;
  const navigate = useNavigate();
  const location = useLocation();
  const [phase, setPhase] = useState('build');
  const [exercises, setExercises] = useState([]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [slideDir, setSlideDir] = useState('next');
  const [startedAt, setStartedAt] = useState(null);
  const [graphId, setGraphId] = useState(null);
  const [title, setTitle] = useState('');
  const [planNotes, setPlanNotes] = useState('');
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [restEndsAt, setRestEndsAt] = useState(null);
  const [restDone, setRestDone] = useState(false);
  const [save, setSave] = useState({ status: 'idle', error: '' });
  const [notice, setNotice] = useState('');
  const [summary, setSummary] = useState({ volume: 0, sets: 0, prs: [] });
  const [detail, setDetail] = useState(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(null);
  const [confirmFinish, setConfirmFinish] = useState(false);
  const [pendingCount, setPendingCount] = useState(0);
  const [storageFailed, setStorageFailed] = useState(false);
  const [recentSessions, setRecentSessions] = useState([]);
  const [recentSessionsLoaded, setRecentSessionsLoaded] = useState(false);
  const loadedFor = useRef(null);
  const focusAppliedRef = useRef(false);
  const finishingRef = useRef(false);

  // Hydrate or reset cleanly whenever the active user changes so one account's draft can never leak into another.
  useEffect(() => {
    if (!userId) {
      loadedFor.current = null;
      return;
    }
    if (loadedFor.current === userId) return;
    loadedFor.current = userId;
    const draft = readDraft(userId);
    queueMicrotask(() => {
      if (draft?.sessionExercises.length) {
        setExercises(draft.sessionExercises);
        setPhase(draft.phase);
        setActiveIndex(draft.activeIndex);
        setStartedAt(draft.startedAt);
        setGraphId(draft.graphId);
        setTitle(draft.title || '');
        setPlanNotes(draft.planNotes || '');
        setRestEndsAt(draft.restEndsAt && draft.restEndsAt > Date.now() ? draft.restEndsAt : null);
      } else {
        setExercises([]);
        setPhase('build');
        setActiveIndex(0);
        setStartedAt(null);
        setGraphId(null);
        setTitle(location.state?.focusSplit || '');
        setPlanNotes('');
        setRestEndsAt(null);
      }
      setSave({ status: 'idle', error: '' });
      setNotice('');
      setDetail(null);
      setConfirmClear(false);
      setConfirmRemove(null);
    });
  }, [userId, location.state?.focusSplit]);

  // Apply Home focus split title only when navigating into an empty builder.
  useEffect(() => {
    const focusSplit = location.state?.focusSplit;
    if (!focusSplit || !userId || focusAppliedRef.current) return;
    focusAppliedRef.current = true;
    if (readDraft(userId)?.sessionExercises?.length) return;
    queueMicrotask(() => {
      setTitle((current) => current || focusSplit);
    });
  }, [location.state?.focusSplit, userId]);

  // Browser recovery is user-scoped. Clearing the last exercise in build mode removes the stored draft.
  useEffect(() => {
    if (!userId || loadedFor.current !== userId || phase === 'complete') return;
    if (!exercises.length && phase === 'build' && !startedAt) {
      clearDraft(userId);
      return;
    }
    if (!exercises.length) return;
    const ok = writeDraft(userId, {
      phase,
      activeIndex,
      startedAt,
      graphId,
      title: title || null,
      planNotes: planNotes || null,
      restEndsAt,
      sessionExercises: exercises,
    });
    queueMicrotask(() => setStorageFailed((previous) => (previous === !ok ? previous : !ok)));
  }, [activeIndex, exercises, graphId, phase, planNotes, restEndsAt, startedAt, title, userId]);

  const refreshPending = useCallback(() => {
    if (userId) setPendingCount(getPendingWorkouts(userId).length);
  }, [userId]);

  useEffect(() => {
    if (!userId) return undefined;
    let alive = true;
    const run = () => syncPendingWorkouts(userId).then(() => { if (alive) refreshPending(); }).catch(() => {});
    queueMicrotask(() => { refreshPending(); if (navigator.onLine !== false) run(); });
    fetchAllSessions(userId)
      .then((rows) => {
        if (alive) {
          setRecentSessions(rows);
          setRecentSessionsLoaded(true);
        }
      })
      .catch(() => {
        if (alive) setRecentSessionsLoaded(false);
      });
    window.addEventListener('online', run);
    return () => {
      alive = false;
      window.removeEventListener('online', run);
    };
  }, [userId, refreshPending]);

  // Map exercise_id -> last completed working set summary from recent history.
  const previousByExercise = useMemo(() => {
    const map = new Map();
    for (const session of recentSessions) {
      for (const item of session.session_exercises || []) {
        const exId = item.exercises?.id || item.exercise_id;
        if (!exId || map.has(exId)) continue;
        const working = (item.sets || []).filter((s) => s.completed === true && !s.is_warmup && Number(s.reps) > 0);
        if (!working.length) continue;
        const best = working.reduce((top, s) => (Number(s.weight_kg) >= Number(top.weight_kg) ? s : top), working[0]);
        map.set(exId, {
          weight: Number(best.weight_kg) || 0,
          reps: Number(best.reps) || 0,
          sets: working.length,
        });
      }
    }
    return map;
  }, [recentSessions]);

  const savingLock = save.status === 'saving';
  const active = exercises[activeIndex];
  const completedSets = useMemo(
    () => exercises.reduce((sum, item) => sum + item.sets.filter((set) => set.completed).length, 0),
    [exercises],
  );
  const totalSets = useMemo(
    () => exercises.reduce((sum, item) => sum + item.sets.length, 0),
    [exercises],
  );

  const addExercise = (exercise) => {
    setExercises((current) => (current.some((item) => item.exercise.id === exercise.id) ? current : [...current, buildExercise(exercise)]));
  };

  const moveExercise = (index, delta) => {
    if (savingLock) return;
    const target = index + delta;
    if (target < 0 || target >= exercises.length) return;
    setExercises((current) => {
      const next = [...current];
      const [moved] = next.splice(index, 1);
      next.splice(target, 0, moved);
      return next;
    });
    setActiveIndex((current) => (current === index ? target : current === target ? index : current));
  };

  const updateSet = useCallback((exerciseIndex, setIndex, field, value) => {
    setExercises((current) => current.map((item, index) => (index !== exerciseIndex ? item : ({
      ...item,
      sets: item.sets.map((set, row) => (row !== setIndex ? set : { ...set, [field]: value })),
    }))));
  }, []);

  const updateExercise = useCallback((exerciseIndex, patch) => {
    setExercises((current) => current.map((item, index) => (index === exerciseIndex ? { ...item, ...patch } : item)));
  }, []);

  const addSet = (exerciseIndex) => {
    if (savingLock) return;
    setExercises((current) => current.map((item, index) => {
      if (index !== exerciseIndex) return item;
      const last = item.sets.at(-1);
      return {
        ...item,
        sets: [
          ...item.sets,
          blankSet({
            weight_kg: last?.weight_kg ?? '',
            reps: last?.reps ?? '',
          }),
        ],
      };
    }));
  };

  const deleteSet = (exerciseIndex, setIndex) => {
    if (savingLock) return;
    setExercises((current) => current.map((item, index) => {
      if (index !== exerciseIndex || item.sets.length <= 1) return item;
      return { ...item, sets: item.sets.filter((_, row) => row !== setIndex) };
    }));
    setDetail(null);
  };

  const performRemoveExercise = (exerciseIndex) => {
    setExercises((current) => current.filter((_, index) => index !== exerciseIndex));
    setActiveIndex((index) => Math.max(0, Math.min(index, exercises.length - 2)));
    setConfirmRemove(null);
  };

  const removeExercise = (exerciseIndex) => {
    if (savingLock) return;
    const item = exercises[exerciseIndex];
    if (!item) return;
    if (item.sets.some((s) => s.completed)) {
      setConfirmRemove({ index: exerciseIndex, name: item.exercise.name });
      return;
    }
    performRemoveExercise(exerciseIndex);
  };

  const toggleSet = (exerciseIndex, setIndex) => {
    if (savingLock) return;
    const target = exercises[exerciseIndex]?.sets[setIndex];
    if (!target) return;
    if (!target.completed && !isValidCompletedSetInput(target.weight_kg, target.reps)) {
      setNotice('Enter a valid weight (0–1000 kg) and whole-number reps (1–500) before completing this set.');
      return;
    }
    setNotice('');
    updateSet(exerciseIndex, setIndex, 'completed', !target.completed);
    if (!target.completed) {
      setRestDone(false);
      setRestEndsAt(Date.now() + Math.max(15, Number(exercises[exerciseIndex]?.plannedRestSeconds) || 90) * 1000);
    }
  };

  const startWorkout = () => {
    if (!exercises.length) return;
    setStartedAt((current) => current || Date.now());
    setGraphId((current) => current || newId());
    setPhase('active');
    setNotice('');
    setSave({ status: 'idle', error: '' });
  };

  const backToBuilder = () => {
    if (savingLock) return;
    setPhase('build');
  };

  const resetWorkout = () => {
    if (userId) clearDraft(userId);
    setExercises([]);
    setPhase('build');
    setRestEndsAt(null);
    setRestDone(false);
    setStartedAt(null);
    setGraphId(null);
    setTitle('');
    setPlanNotes('');
    setActiveIndex(0);
    setNotice('');
    setSave({ status: 'idle', error: '' });
    setDetail(null);
    setConfirmClear(false);
    setConfirmRemove(null);
  };

  const finishWorkout = async () => {
    if (!userId || save.status === 'saving' || finishingRef.current) return;
    finishingRef.current = true;
    try {
      const id = graphId || newId();
      if (!graphId) setGraphId(id);
      const graph = buildWorkoutGraph({
        graphId: id,
        exercises,
        startedAt,
        title,
        fallbackTitle: inferTitle(exercises),
        notes: planNotes,
      });
      if (!graph) {
        setSave({
          status: 'error',
          error: 'Complete at least one set with one or more reps to finish your workout.',
          retry: false,
        });
        return;
      }
      const prs = recentSessionsLoaded ? detectSessionPRs(exercises, recentSessions) : [];
      setSave({ status: 'saving', error: '' });
      const { error } = await sendWorkoutGraph(graph);
      if (!error) {
        removePendingWorkout(userId, graph.id);
        clearDraft(userId);
        setRestEndsAt(null);
        setSummary({ volume: totalVolume(exercises), sets: workingSetCount(exercises), prs });
        setSave({ status: 'saved', error: '' });
        setPhase('complete');
        fetchAllSessions(userId, { force: true }).then((rows) => {
          setRecentSessions(rows);
          setRecentSessionsLoaded(true);
        }).catch(() => {});
        return;
      }
      if (isNetworkError(error)) {
        const labels = Object.fromEntries(
          graph.exercises
            .map((row) => [row.exercise_id, exercises.find((item) => item.exercise?.id === row.exercise_id)?.exercise || null])
            .filter(([, value]) => value)
            .map(([exId, value]) => [exId, { name: value.name ?? null, muscle_group: value.muscle_group ?? null }]),
        );
        if (enqueuePendingWorkout(userId, graph, { error: String(error.message || error), labels })) {
          clearDraft(userId);
          refreshPending();
          setRestEndsAt(null);
          setSummary({ volume: totalVolume(exercises), sets: workingSetCount(exercises), prs });
          setSave({ status: 'queued', error: '' });
          setPhase('complete');
          return;
        }
      }
      setSave({
        status: 'error',
        error: error.message || 'Workout could not be saved. Your entries are kept on this device.',
        retry: true,
      });
    } finally {
      finishingRef.current = false;
    }
  };

  const retryPending = async () => {
    if (!userId) return;
    await syncPendingWorkouts(userId).catch(() => {});
    refreshPending();
    if (!getPendingWorkouts(userId).length) setSave({ status: 'saved', error: '' });
  };

  if (phase === 'complete') {
    return (
      <WorkoutComplete
        status={save.status}
        volume={summary.volume}
        sets={summary.sets}
        prs={summary.prs}
        pendingCount={pendingCount}
        onRetry={retryPending}
        onHome={() => navigate('/')}
        onAnother={resetWorkout}
      />
    );
  }

  const detailSet = detail ? exercises[detail.exerciseIndex]?.sets[detail.setIndex] : null;
  const splitOptions = Array.isArray(profile?.custom_split) ? profile.custom_split.filter(Boolean) : [];

  return (
    <div className={`experience workout-experience ${phase === 'active' ? 'is-active-workout' : ''}`}>
      {phase === 'build' ? (
        <>
          <section className="workout-builder-head">
            <p className="eyebrow">{title || 'Create a session'}</p>
            <h1>Train with<br />a clear focus.</h1>
            <p>{planNotes || 'Pick your movements, then move through one focused set at a time.'}</p>
            <Link to="/import" className="builder-import">
              Have a plan already? <span>Import it</span>
            </Link>
          </section>

          <section className="builder-meta" aria-label="Session details">
            <label className="builder-field">
              <span>Session title</span>
              <input
                type="text"
                maxLength={100}
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                placeholder="e.g. Upper Body, Push Day"
              />
            </label>
            {splitOptions.length > 0 && (
              <div className="builder-split-chips" role="group" aria-label="Your split rotation">
                {splitOptions.map((day) => (
                  <button
                    key={day}
                    type="button"
                    className={title === day ? 'is-selected' : ''}
                    aria-pressed={title === day}
                    onClick={() => setTitle(day)}
                  >
                    {day}
                  </button>
                ))}
              </div>
            )}
            <label className="builder-field">
              <span>Session notes (optional)</span>
              <input
                type="text"
                maxLength={400}
                value={planNotes}
                onChange={(event) => setPlanNotes(event.target.value)}
                placeholder="Energy, focus, or warm-up plan"
              />
            </label>
          </section>

          {pendingCount > 0 && (
            <div className="inline-state pending-sync-note" role="status">
              <span>{pendingCount} finished {pendingCount === 1 ? 'workout is' : 'workouts are'} not synced yet.</span>
              <button type="button" className="text-action" onClick={retryPending}>
                <RefreshCw size={14} /> Sync now
              </button>
            </div>
          )}

          <section className="builder-list">
            {exercises.length === 0 ? (
              <BuilderEmpty />
            ) : (
              exercises.map((item, index) => (
                <article className="builder-exercise" key={item.exercise.id}>
                  <ExerciseVisual exercise={item.exercise} compact />
                  <div>
                    <p>{item.exercise.muscle_group || 'Movement'}</p>
                    <h2>{item.exercise.name}</h2>
                    <span>
                      {item.sets.length} planned {item.sets.length === 1 ? 'set' : 'sets'}
                      {item.plannedRestSeconds ? ` · ${item.plannedRestSeconds}s rest` : ''}
                    </span>
                  </div>
                  <div className="builder-item-actions">
                    <button
                      type="button"
                      className="icon-button"
                      onClick={() => moveExercise(index, -1)}
                      disabled={index === 0}
                      aria-label={`Move ${item.exercise.name} up`}
                    >
                      <ArrowUp size={15} />
                    </button>
                    <button
                      type="button"
                      className="icon-button"
                      onClick={() => moveExercise(index, 1)}
                      disabled={index === exercises.length - 1}
                      aria-label={`Move ${item.exercise.name} down`}
                    >
                      <ArrowDown size={15} />
                    </button>
                    <button
                      type="button"
                      className="icon-button"
                      onClick={() => removeExercise(index)}
                      aria-label={`Remove ${item.exercise.name}`}
                    >
                      <X size={18} />
                    </button>
                  </div>
                </article>
              ))
            )}
          </section>

          <button type="button" className="add-movement" onClick={() => setLibraryOpen(true)}>
            <Plus size={18} /> Add movement
          </button>

          <div className="workout-dock">
            <span>{exercises.length ? `${exercises.length} ${exercises.length === 1 ? 'movement' : 'movements'} ready` : 'Build your session'}</span>
            <button type="button" className="primary-action" disabled={!exercises.length} onClick={startWorkout}>
              <Sparkles size={17} /> {startedAt ? 'Resume workout' : 'Begin workout'}
            </button>
          </div>

          {exercises.length > 0 && (
            <button
              type="button"
              className="text-action builder-clear"
              onClick={() => (hasLoggedSets(exercises) ? setConfirmClear(true) : resetWorkout())}
            >
              <Trash2 size={15} /> Clear session
            </button>
          )}

          <DomainLinks
            label="Train"
            title="More ways to start"
            items={[
              { to: '/library', icon: BookOpen, title: 'Library', copy: 'Browse movements' },
              { to: '/import', icon: Upload, title: 'Import', copy: 'Parse a plan' },
              { to: '/history', icon: History, title: 'History', copy: 'Review sessions' },
            ]}
          />
        </>
      ) : (
        <>
          <section className="active-topline">
            <button
              className="icon-button"
              onClick={backToBuilder}
              disabled={savingLock}
              type="button"
              aria-label="Back to workout builder"
            >
              <ChevronLeft size={21} />
            </button>
            <span>{completedSets} sets logged</span>
            <HoldButton
              className="finish-hold"
              size="sm"
              holdTime={850}
              resetAfter={750}
              disabled={savingLock}
              backgroundColor="rgba(11,36,68,.82)"
              fillColor="#007aff"
              onHold={finishWorkout}
              onTap={() => setConfirmFinish(true)}
              doneLabel="Saving…"
              icon={<Check size={14} />}
            >
              Hold to finish
            </HoldButton>
          </section>

          <div
            className="workout-progress"
            role="progressbar"
            aria-label={`${completedSets} of ${totalSets} sets completed`}
            aria-valuemin={0}
            aria-valuemax={Math.max(1, totalSets)}
            aria-valuenow={completedSets}
          >
            <span style={{ width: `${Math.min(100, (completedSets / Math.max(1, totalSets)) * 100)}%` }} />
          </div>

          <p className={`draft-note ${storageFailed ? 'is-warning' : ''}`}>
            {storageFailed
              ? 'This device could not store your progress. Finish soon so nothing is lost.'
              : 'Saved on this device as you go · Hold finish button to save'}
          </p>

          {restEndsAt && (
            <RestTimer
              endsAt={restEndsAt}
              onExtend={() => setRestEndsAt((current) => (current || Date.now()) + 30_000)}
              onComplete={() => {
                setRestEndsAt(null);
                setRestDone(true);
                try { navigator.vibrate?.([120, 60, 120]); } catch { /* ignore */ }
              }}
              onClose={() => { setRestEndsAt(null); setRestDone(false); }}
            />
          )}

          {restDone && !restEndsAt && (
            <div className="inline-state rest-complete-banner" role="status">
              <span>Rest complete — ready for your next set.</span>
              <button type="button" className="text-action" onClick={() => setRestDone(false)}>Dismiss</button>
            </div>
          )}

          {active && (
            <ActiveExercise
              key={active.exercise.id}
              item={active}
              slideDir={slideDir}
              previous={previousByExercise.get(active.exercise.id)}
              exerciseIndex={activeIndex}
              disabled={savingLock}
              updateSet={updateSet}
              updateExercise={updateExercise}
              toggleSet={toggleSet}
              addSet={addSet}
              openDetail={(setIndex) => !savingLock && setDetail({ exerciseIndex: activeIndex, setIndex })}
            />
          )}

          <div className="movement-pager">
            <button
              type="button"
              onClick={() => {
                setSlideDir('prev');
                setActiveIndex((index) => Math.max(0, index - 1));
              }}
              disabled={activeIndex === 0 || savingLock}
              aria-label="Previous movement"
            >
              <ChevronLeft size={20} />
            </button>
            <span>{activeIndex + 1} / {exercises.length}</span>
            <button
              type="button"
              onClick={() => {
                setSlideDir('next');
                setActiveIndex((index) => Math.min(exercises.length - 1, index + 1));
              }}
              disabled={activeIndex === exercises.length - 1 || savingLock}
              aria-label="Next movement"
            >
              <ChevronRight size={20} />
            </button>
          </div>

          <button
            type="button"
            className="text-action active-add-movement"
            disabled={savingLock}
            onClick={() => setLibraryOpen(true)}
          >
            <Plus size={16} /> Add another movement
          </button>

          {notice && <div className="inline-state is-error" role="alert">{notice}</div>}
          {save.status === 'saving' && <div className="inline-state" role="status">Saving to your account…</div>}
          {save.status === 'error' && (
            <div className="inline-state is-error" role="alert">
              <span>{save.error}</span>
              {save.retry !== false && (
                <button type="button" className="text-action" onClick={finishWorkout}>
                  <RefreshCw size={14} /> Retry save
                </button>
              )}
            </div>
          )}
        </>
      )}

      {libraryOpen && (
        <ExerciseLibrary
          close={() => setLibraryOpen(false)}
          add={addExercise}
          selectedIds={new Set(exercises.map((item) => item.exercise.id))}
        />
      )}

      {detail && detailSet && (
        <SetDetailSheet
          set={detailSet}
          index={detail.setIndex}
          canDelete={exercises[detail.exerciseIndex].sets.length > 1}
          exerciseName={exercises[detail.exerciseIndex].exercise.name}
          update={(field, value) => updateSet(detail.exerciseIndex, detail.setIndex, field, value)}
          onDelete={() => deleteSet(detail.exerciseIndex, detail.setIndex)}
          close={() => setDetail(null)}
        />
      )}

      {confirmRemove && (
        <ConfirmSheet
          danger
          title={`Remove ${confirmRemove.name}?`}
          body="This movement already has completed sets in this session."
          confirmLabel="Remove movement"
          onConfirm={() => performRemoveExercise(confirmRemove.index)}
          onCancel={() => setConfirmRemove(null)}
        />
      )}

      {confirmClear && (
        <ConfirmSheet
          danger
          title="Clear this session?"
          body={`${completedSets} logged ${completedSets === 1 ? 'set' : 'sets'} will be deleted from this device. This cannot be undone.`}
          confirmLabel="Clear session"
          onConfirm={resetWorkout}
          onCancel={() => setConfirmClear(false)}
        />
      )}

      {confirmFinish && (
        <ConfirmSheet
          title="Finish this workout?"
          body={
            completedSets > 0
              ? `Save ${completedSets} completed ${completedSets === 1 ? 'set' : 'sets'} to your training history.`
              : 'Complete at least one set with 1 or more reps before finishing.'
          }
          confirmLabel="Finish workout"
          onConfirm={() => {
            setConfirmFinish(false);
            finishWorkout();
          }}
          onCancel={() => setConfirmFinish(false)}
        />
      )}
    </div>
  );
}

// Only this component ticks; the rest of the screen does not re-render while resting.
const RestTimer = memo(function RestTimer({ endsAt, onExtend, onComplete, onClose }) {
  const [now, setNow] = useState(() => Date.now());
  const firedRef = useRef(false);
  useEffect(() => {
    firedRef.current = false;
  }, [endsAt]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      const current = Date.now();
      setNow(current);
      if (endsAt - current <= 0 && !firedRef.current) {
        firedRef.current = true;
        onComplete?.();
      }
    }, 500);
    return () => window.clearInterval(timer);
  }, [endsAt, onComplete]);

  const remaining = Math.max(0, Math.ceil((endsAt - now) / 1000));
  return (
    <div className="rest-glass" role="timer" aria-label="Rest timer">
      <Clock3 size={16} aria-hidden="true" />
      <span>Rest</span>
      <strong>{formatClock(remaining)}</strong>
      <button type="button" onClick={onExtend} aria-label="Add 30 seconds to rest">
        <TimerReset size={15} /> +30
      </button>
      <button type="button" onClick={onClose}>Skip</button>
    </div>
  );
});

function BuilderEmpty() {
  return (
    <div className="builder-empty">
      <ExerciseVisual exercise={{ name: 'Barbell Bench Press' }} />
      <h2>Start with a movement.</h2>
      <p>Add exercises from the library, or bring in a plan from Coach or Import.</p>
    </div>
  );
}

function ActiveExercise({
  item,
  slideDir,
  previous,
  exerciseIndex,
  disabled,
  updateSet,
  updateExercise,
  toggleSet,
  addSet,
  openDetail,
}) {
  const currentSet = Math.min(item.sets.findIndex((set) => !set.completed) + 1 || item.sets.length, item.sets.length);
  const rest = Number(item.plannedRestSeconds) || 90;
  return (
    <section className={`active-exercise-card ${slideDir === 'prev' ? 'is-prev' : 'is-next'}`}>
      <div className="active-exercise-head">
        <ExerciseVisual exercise={item.exercise} />
        <div>
          <p className="eyebrow">{item.exercise.muscle_group || 'Movement'} · target set</p>
          <h1>{item.exercise.name}</h1>
          <span>Set {currentSet} of {item.sets.length} · {rest}s rest</span>
          {previous && (
            <small className="exercise-previous">
              Last logged: {previous.weight} kg × {previous.reps} ({previous.sets} {previous.sets === 1 ? 'set' : 'sets'})
            </small>
          )}
          {item.planNotes && <small className="exercise-instruction">{item.planNotes}</small>}
          {item.exercise.form_cues?.[0] && <small className="exercise-instruction">Form cue: {item.exercise.form_cues[0]}</small>}
        </div>
      </div>

      <div className="set-table">
        <div className="set-label-row">
          <span>Set</span>
          <span>Weight (kg)</span>
          <span>Reps</span>
          <span>Done</span>
        </div>
        {item.sets.map((set, setIndex) => (
          <SetRow
            key={set.id}
            set={set}
            index={setIndex}
            disabled={disabled}
            update={(field, value) => updateSet(exerciseIndex, setIndex, field, value)}
            complete={() => toggleSet(exerciseIndex, setIndex)}
            openDetail={() => openDetail(setIndex)}
          />
        ))}
      </div>

      <button className="add-set-button" type="button" disabled={disabled} onClick={() => addSet(exerciseIndex)}>
        <Plus size={16} /> Add set
      </button>

      <div className="exercise-extras">
        <div className="rest-adjust" role="group" aria-label="Rest between sets">
          <button
            type="button"
            disabled={disabled}
            onClick={() => updateExercise(exerciseIndex, { plannedRestSeconds: Math.max(15, rest - 15) })}
            aria-label="Reduce rest by 15 seconds"
          >
            −15s
          </button>
          <span>Rest {rest}s</span>
          <button
            type="button"
            disabled={disabled}
            onClick={() => updateExercise(exerciseIndex, { plannedRestSeconds: Math.min(600, rest + 15) })}
            aria-label="Increase rest by 15 seconds"
          >
            +15s
          </button>
        </div>
        <input
          className="exercise-note-input"
          aria-label={`Notes for ${item.exercise.name}`}
          disabled={disabled}
          maxLength={500}
          value={item.notes || ''}
          onChange={(event) => updateExercise(exerciseIndex, { notes: event.target.value })}
          placeholder="Exercise note (optional)"
        />
      </div>
    </section>
  );
}

function SetRow({ set, index, disabled, update, complete, openDetail }) {
  const adjust = (field, amount) => {
    if (disabled || set.completed) return;
    const current = Number(set[field]);
    const next = Math.max(0, Math.round(((Number.isFinite(current) ? current : 0) + amount) * 10) / 10);
    update(field, String(next));
  };
  const parts = [
    set.rpe !== '' && `RPE ${set.rpe}`,
    set.rir !== '' && `RIR ${set.rir}`,
    set.is_warmup && 'Warm-up',
    set.notes && 'Note',
  ].filter(Boolean);
  const locked = disabled || set.completed;
  return (
    <div className={`set-row ${set.completed ? 'is-complete' : ''} ${set.is_warmup ? 'is-warmup' : ''}`}>
      <span className="set-number">{set.is_warmup ? 'W' : index + 1}</span>
      <div className="numeric-control" role="group" aria-label={`Set ${index + 1} weight`}>
        <button type="button" disabled={locked} onClick={() => adjust('weight_kg', -2.5)} aria-label={`Reduce set ${index + 1} weight`}>−</button>
        <input
          aria-label={`Set ${index + 1} weight in kilograms`}
          disabled={locked}
          value={set.weight_kg}
          onChange={(event) => update('weight_kg', event.target.value)}
          inputMode="decimal"
          placeholder="0"
        />
        <button type="button" disabled={locked} onClick={() => adjust('weight_kg', 2.5)} aria-label={`Increase set ${index + 1} weight`}>+</button>
      </div>
      <div className="numeric-control" role="group" aria-label={`Set ${index + 1} repetitions`}>
        <button type="button" disabled={locked} onClick={() => adjust('reps', -1)} aria-label={`Reduce set ${index + 1} reps`}>−</button>
        <input
          aria-label={`Set ${index + 1} reps`}
          disabled={locked}
          value={set.reps}
          onChange={(event) => update('reps', event.target.value)}
          inputMode="numeric"
          placeholder="0"
        />
        <button type="button" disabled={locked} onClick={() => adjust('reps', 1)} aria-label={`Increase set ${index + 1} reps`}>+</button>
      </div>
      <button
        type="button"
        className="complete-set"
        disabled={disabled}
        onClick={complete}
        aria-pressed={set.completed}
        aria-label={set.completed ? `Uncomplete set ${index + 1}` : `Complete set ${index + 1}`}
      >
        {set.completed ? <Check size={17} /> : <span />}
      </button>
      <button
        type="button"
        className="set-detail-chip"
        disabled={disabled}
        onClick={openDetail}
        aria-label={`Set ${index + 1} details: RPE, RIR, warm-up and note`}
      >
        {parts.length ? parts.join(' · ') : 'RPE · RIR · warm-up · note'}
        <ChevronRight size={13} />
      </button>
    </div>
  );
}

function Choice({ value, current, onPick, label }) {
  const selected = current === value;
  return (
    <button
      type="button"
      className={`choice-chip ${selected ? 'is-selected' : ''}`}
      aria-pressed={selected}
      aria-label={`${label} ${value}`}
      onClick={() => onPick(selected ? '' : value)}
    >
      {value}
    </button>
  );
}

function SetDetailSheet({ set, index, canDelete, exerciseName, update, onDelete, close }) {
  const setTag = (tag) => {
    const note = String(set.notes || '');
    if (note.includes(tag)) return;
    update('notes', note.trim() ? `${note.trim()} · ${tag}` : tag);
  };
  return (
    <Sheet className="more-sheet set-detail-sheet" ariaLabel={`Set ${index + 1} details`} onClose={close}>
      <div className="sheet-heading">
        <div>
          <p className="eyebrow">{exerciseName}</p>
          <h2>Set {index + 1} details</h2>
        </div>
        <button className="icon-button" onClick={close} type="button" aria-label="Close set details">
          <X size={20} />
        </button>
      </div>

      <p className="detail-label">RPE (effort, 1–10)</p>
      <div className="choice-grid is-rpe">
        {RPE_VALUES.map((value) => (
          <Choice key={value} value={value} current={set.rpe} label="RPE" onPick={(next) => update('rpe', next)} />
        ))}
      </div>

      <p className="detail-label">RIR (reps in reserve)</p>
      <div className="choice-grid is-rir">
        {RIR_VALUES.map((value) => (
          <Choice key={value} value={value} current={set.rir} label="RIR" onPick={(next) => update('rir', next)} />
        ))}
      </div>

      <label className="warmup-toggle">
        <input
          type="checkbox"
          checked={set.is_warmup === true}
          onChange={(event) => update('is_warmup', event.target.checked)}
        />
        <span>
          <strong>Warm-up set</strong>
          <small>Saved, but left out of volume and progress.</small>
        </span>
      </label>

      <div className="set-tag-row" role="group" aria-label="Quick set tags">
        <button type="button" className="choice-chip" onClick={() => setTag('To failure')}>To failure</button>
        <button type="button" className="choice-chip" onClick={() => setTag('Drop set')}>Drop set</button>
      </div>

      <label className="detail-note">
        Set note
        <input
          maxLength={500}
          value={set.notes || ''}
          onChange={(event) => update('notes', event.target.value)}
          placeholder="Optional"
        />
      </label>

      <div className="sheet-footer-actions">
        <button type="button" className="primary-action" onClick={close}>Done</button>
        {canDelete && (
          <button type="button" className="text-action is-danger" onClick={onDelete}>
            <Trash2 size={15} /> Remove set
          </button>
        )}
      </div>
    </Sheet>
  );
}

function ExerciseLibrary({ close, add, selectedIds }) {
  const [query, setQuery] = useState('');
  const { rows, loading, failed, retry } = useExerciseCatalog(query, true);
  const { visible, hasMore, more, sentinelRef } = useIncrementalList(rows, 24);
  return (
    <Sheet className="exercise-sheet" ariaLabel="Exercise library" onClose={close}>
      <div className="sheet-heading">
        <div>
          <p className="eyebrow">Exercise library</p>
          <h2>Find your movement.</h2>
        </div>
        <button className="icon-button" onClick={close} type="button" aria-label="Close exercise library">
          <X size={20} />
        </button>
      </div>
      <label className="search-field">
        <Search size={18} />
        <input
          autoFocus
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search exercises or aliases (e.g. rdl, ohp)"
          aria-label="Search exercises"
        />
      </label>
      <div className="exercise-results">
        {failed ? (
          <p className="quiet-state">
            The library could not load.{' '}
            <button type="button" className="text-action" onClick={retry}>Try again</button>
          </p>
        ) : loading ? (
          <LibrarySkeleton />
        ) : rows.length ? (
          <>
            {visible.map((exercise) => (
              <button
                className="library-item"
                type="button"
                key={exercise.id}
                onClick={() => add(exercise)}
                disabled={selectedIds.has(exercise.id)}
              >
                <ExerciseVisual exercise={exercise} compact />
                <span>
                  <strong>{exercise.name}</strong>
                  <small>{exercise.primary_muscles?.join(' · ') || exercise.muscle_group || 'Movement'} · {exercise.difficulty}</small>
                </span>
                {selectedIds.has(exercise.id) ? <Check size={18} /> : <Plus size={18} />}
              </button>
            ))}
            {hasMore && (
              <div ref={sentinelRef} className="library-more">
                <button type="button" className="text-action" onClick={more}>Show more</button>
              </div>
            )}
          </>
        ) : (
          <p className="quiet-state">No exercises match that search.</p>
        )}
      </div>
    </Sheet>
  );
}

function LibrarySkeleton() {
  return (
    <div className="library-skeleton" aria-label="Loading exercise library">
      <span /><span /><span /><span />
    </div>
  );
}

function WorkoutComplete({ status, volume, sets, prs = [], pendingCount, onRetry, onHome, onAnother }) {
  const queued = status === 'queued';
  return (
    <div className="experience completion-experience">
      <div className={`completion-burst ${queued ? 'is-pending' : ''}`}>
        {queued ? <RefreshCw size={36} /> : <Check size={38} />}
      </div>
      <p className="eyebrow">{queued ? 'Not synced yet' : 'Workout complete'}</p>
      <h1>{queued ? 'Stored on this device.' : 'Strong work.'}</h1>
      <p className="completion-copy" role="status">
        {queued
          ? 'You appear to be offline. This workout is kept on this device and will sync automatically when you reconnect.'
          : 'Saved to your account.'}
      </p>
      <div className="completion-metrics">
        <div><strong>{kg(volume)}</strong><span>kg volume</span></div>
        <div><strong>{sets}</strong><span>working sets</span></div>
      </div>
      {prs.length > 0 && (
        <section className="completion-prs" aria-label="New personal records">
          <p className="eyebrow"><Trophy size={14} /> New personal {prs.length === 1 ? 'record' : 'records'}</p>
          <ul>
            {prs.slice(0, 3).map((pr) => (
              <li key={pr.name}>
                <strong>{pr.name}</strong>
                <span>{pr.weight} kg × {pr.reps} · {Math.round(pr.e1rm)} kg e1RM</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {queued && pendingCount > 0 && (
        <button type="button" className="secondary-action" onClick={onRetry}>
          <RefreshCw size={16} /> Try syncing now
        </button>
      )}
      <button type="button" className="primary-action" onClick={onAnother}>Build next workout</button>
      <button type="button" className="text-action completion-home" onClick={onHome}>Back home</button>
    </div>
  );
}
