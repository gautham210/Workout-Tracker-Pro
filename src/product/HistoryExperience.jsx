import { useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, CloudOff, Copy, Dumbbell, History, RotateCcw, Trash2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { supabase } from '../lib/supabase';
import ConfirmSheet from './ConfirmSheet';
import ExerciseVisual from './ExerciseVisual';
import AnimatedList from './react-bits/AnimatedList';
import { addLocalDays, localDayKey, localDayStart, sessionVolume } from './analytics';
import { fetchSessionPage } from './analyticsData';
import { getPendingWorkouts, removePendingWorkout } from './pendingSync';
import useDraftHandoff from './useDraftHandoff';
import { blankSet, buildExercise } from './workoutDraft';
import './dataExperiences.css';

const PAGE = 20;
const kg = (value) => new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 }).format(Number(value) || 0);

async function loadPending(userId) {
  try {
    const rows = await getPendingWorkouts(userId);
    return Array.isArray(rows) ? rows : [];
  } catch {
    return [];
  }
}

function pendingToSession(item, index) {
  const graph = item?.graph;
  if (!graph || typeof graph !== 'object') return null;
  const labels = item.labels && typeof item.labels === 'object' ? item.labels : {};
  const rows = Array.isArray(graph.exercises) ? graph.exercises : [];

  const date = Number.isFinite(Date.parse(graph.date))
    ? graph.date
    : Number.isFinite(Number(item.queuedAt))
      ? new Date(item.queuedAt).toISOString()
      : null;
  if (!date) return null;

  return {
    id: `pending-${graph.id || item.id || index}`,
    rawId: graph.id || item.id || null,
    pending: true,
    date,
    split_type: graph.split_type ?? null,
    split_day: graph.split_day ?? null,
    notes: graph.notes ?? null,
    duration_minutes: Number.isFinite(Number(graph.duration_minutes)) ? Number(graph.duration_minutes) : null,
    session_exercises: rows.map((row, i) => {
      const label = labels[row?.exercise_id] || {};
      return {
        id: row?.id || `p${i}`,
        order_index: Number.isFinite(Number(row?.order_index)) ? Number(row.order_index) : i,
        notes: row?.notes ?? null,
        rest_seconds: row?.rest_seconds ?? null,
        exercises: { id: row?.exercise_id, name: label.name ?? null, muscle_group: label.muscle_group ?? null },
        sets: (Array.isArray(row?.sets) ? row.sets : []).map((set) => ({
          ...set,
          completed: set?.completed === true || set?.completed === 1,
          is_warmup: Boolean(set?.is_warmup),
        })),
      };
    }),
  };
}

function labelDay(key) {
  const today = localDayKey(new Date());
  if (key === today) return 'Today';
  if (key === localDayKey(addLocalDays(new Date(), -1))) return 'Yesterday';
  const date = localDayStart(key);
  return date.toLocaleDateString(undefined, {
    month: 'long',
    day: 'numeric',
    year: date.getFullYear() !== new Date().getFullYear() ? 'numeric' : undefined,
  });
}

function prefersReducedMotion() {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

export default function HistoryExperience() {
  const { user } = useAuth();
  const [sessions, setSessions] = useState([]);
  const [pending, setPending] = useState([]);
  const [total, setTotal] = useState(null);
  const [hasMore, setHasMore] = useState(false);
  const [expanded, setExpanded] = useState(() => {
    if (typeof window === 'undefined') return null;
    return new URLSearchParams(window.location.search).get('session') || null;
  });
  const [state, setState] = useState('loading');
  const [moreState, setMoreState] = useState('idle');
  const [confirmDelete, setConfirmDelete] = useState(null);
  const [actionError, setActionError] = useState('');
  const { request, dialog } = useDraftHandoff();

  const [reloadKey, setReloadKey] = useState(0);
  const retry = () => {
    setState('loading');
    setReloadKey((key) => key + 1);
  };

  useEffect(() => {
    if (!user?.id) return undefined;
    const onSessionsChanged = () => setReloadKey((key) => key + 1);
    window.addEventListener('wtp:sessions-changed', onSessionsChanged);
    return () => window.removeEventListener('wtp:sessions-changed', onSessionsChanged);
  }, [user?.id]);

  useEffect(() => {
    if (!user?.id) return undefined;
    let alive = true;
    Promise.all([
      fetchSessionPage(user.id, { from: 0, size: PAGE }),
      loadPending(user.id),
      supabase.from('workout_sessions').select('id', { count: 'exact', head: true }).eq('user_id', user.id).eq('is_finished', true),
    ]).then(([page, queued, count]) => {
      if (!alive) return;
      setSessions(page);
      setPending(queued.map(pendingToSession).filter(Boolean));
      setTotal(count.error ? null : count.count);
      setHasMore(page.length === PAGE);
      setState('ready');
    }).catch(() => {
      if (alive) setState('error');
    });
    return () => { alive = false; };
  }, [user?.id, reloadKey]);

  const loadMore = async () => {
    if (!user?.id || moreState === 'loading') return;
    setMoreState('loading');
    try {
      const page = await fetchSessionPage(user.id, { from: sessions.length, size: PAGE });
      setSessions((current) => {
        const seen = new Set(current.map((item) => item.id));
        return [...current, ...page.filter((item) => !seen.has(item.id))];
      });
      setHasMore(page.length === PAGE);
      setMoreState('idle');
    } catch {
      setMoreState('error');
    }
  };

  const remoteIds = useMemo(() => new Set(sessions.map((s) => s.id).filter(Boolean)), [sessions]);
  const dedupedPending = useMemo(
    () => pending.filter((p) => !p.rawId || !remoteIds.has(p.rawId)),
    [pending, remoteIds],
  );
  const all = useMemo(
    () => [...dedupedPending, ...sessions].sort((a, b) => Date.parse(b.date) - Date.parse(a.date)),
    [dedupedPending, sessions],
  );
  const groups = useMemo(() => {
    const map = new Map();
    for (const session of all) {
      const key = localDayKey(session.date);
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(session);
    }
    return [...map.entries()];
  }, [all]);

  const focusSession = (id) => {
    if (!id) return;
    setExpanded((current) => (current === id ? null : id));
    const el = typeof document !== 'undefined' ? document.getElementById(`history-session-${id}`) : null;
    el?.scrollIntoView?.({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'center' });
  };

  const repeatSession = (session) => {
    if (!user?.id) return;
    const incoming = [...(session.session_exercises || [])]
      .sort((a, b) => (a.order_index || 0) - (b.order_index || 0))
      .filter((item) => item.exercises?.id || item.exercise_id)
      .map((item) => {
        const ex = {
          id: item.exercises?.id || item.exercise_id,
          name: item.exercises?.name || 'Exercise',
          muscle_group: item.exercises?.muscle_group || null,
        };
        const sortedSets = [...(item.sets || [])].sort((a, b) => (a.set_number ?? 0) - (b.set_number ?? 0));
        const sets = sortedSets.length
          ? sortedSets.map((s) => blankSet({
            weight_kg: s.weight_kg != null ? String(s.weight_kg) : '',
            reps: s.reps != null ? String(s.reps) : '',
            is_warmup: Boolean(s.is_warmup),
          }))
          : undefined;
        const built = buildExercise(ex, { restSeconds: item.rest_seconds, notes: item.notes });
        return sets ? { ...built, sets } : built;
      });
    if (!incoming.length) return;
    request({ exercises: incoming, title: session.split_day || null, notes: session.notes || null });
  };

  const performDelete = async (session) => {
    if (!user?.id || !session) return;
    setActionError('');
    if (session.pending) {
      const stillQueued = Boolean(session.rawId && getPendingWorkouts(user.id).some((p) => p.graph?.id === session.rawId || p.id === session.rawId));
      if (session.rawId && stillQueued) {
        removePendingWorkout(user.id, session.rawId);
        setPending((current) => current.filter((item) => item.id !== session.id));
        setConfirmDelete(null);
        return;
      }
      const targetId = session.rawId || session.id;
      if (targetId && !String(targetId).startsWith('pending-')) {
        const { error } = await supabase.from('workout_sessions').delete().eq('id', targetId).eq('user_id', user.id);
        if (error) {
          setActionError(error.message || 'Could not delete workout.');
          setConfirmDelete(null);
          return;
        }
      }
      setPending((current) => current.filter((item) => item.id !== session.id));
      setConfirmDelete(null);
      window.dispatchEvent(new Event('wtp:sessions-changed'));
      return;
    }
    const { error } = await supabase.from('workout_sessions').delete().eq('id', session.id).eq('user_id', user.id);
    if (error) {
      setActionError(error.message || 'Could not delete workout.');
      setConfirmDelete(null);
      return;
    }
    setSessions((current) => current.filter((item) => item.id !== session.id));
    setTotal((count) => (typeof count === 'number' ? Math.max(0, count - 1) : count));
    setConfirmDelete(null);
    window.dispatchEvent(new Event('wtp:sessions-changed'));
  };

  return (
    <div className="experience history-experience">
      <section className="history-hero">
        <div>
          <p className="eyebrow">Training archive</p>
          <h1>Your work,<br />kept honestly.</h1>
          <p>Every completed session is shown from your authenticated training history.</p>
        </div>
        <div className="history-count">
          <History size={17} />
          <strong>{(total ?? sessions.length) + dedupedPending.length}</strong>
          <span>sessions</span>
        </div>
      </section>

      {actionError && <div className="inline-state is-error" role="alert">{actionError}</div>}
      {state === 'loading' && <HistorySkeleton />}
      {state === 'error' && (
        <div className="quiet-panel">
          <RotateCcw size={22} />
          <h2>Your archive is unavailable.</h2>
          <p>Check your connection, then try again.</p>
          <button type="button" className="secondary-action" onClick={retry}>Retry</button>
        </div>
      )}
      {state === 'ready' && all.length === 0 && (
        <div className="quiet-panel history-empty">
          <Dumbbell size={28} />
          <h2>Your first session starts the story.</h2>
          <p>Finish a workout and its real sets, volume, and movements will appear here.</p>
        </div>
      )}
      {state === 'ready' && dedupedPending.length > 0 && (
        <div className="inline-state pending-banner" role="status">
          <CloudOff size={17} />
          <span>
            {dedupedPending.length} {dedupedPending.length === 1 ? 'workout is' : 'workouts are'} saved on this device and not synced yet.{' '}
            {dedupedPending.length === 1 ? 'It' : 'They'} will upload when you are online.
          </span>
        </div>
      )}
      {state === 'ready' && all.length > 0 && (
        <section className="history-motion-strip">
          <div className="section-heading">
            <div>
              <p className="eyebrow">Recent rhythm</p>
              <h2>Tap a session to open it.</h2>
            </div>
          </div>
          <AnimatedList
            items={all.slice(0, 5).map(
              (session) => `${labelDay(localDayKey(session.date))} · ${session.split_day || 'Workout'} · ${kg(sessionVolume(session))} kg${session.pending ? ' · not synced' : ''}`,
            )}
            showGradients={false}
            displayScrollbar={false}
            enableArrowNavigation={false}
            className="history-animated-list"
            itemClassName="history-animated-item"
            onItemSelect={(_, index) => focusSession(all[index]?.id || null)}
          />
        </section>
      )}
      {state === 'ready' && groups.map(([key, daily]) => (
        <section className="history-day" key={key}>
          <p className="history-date">{labelDay(key)}</p>
          {daily.map((session) => (
            <SessionRow
              key={session.id}
              session={session}
              open={expanded === session.id}
              toggle={() => setExpanded((id) => (id === session.id ? null : session.id))}
              onRepeat={() => repeatSession(session)}
              onDelete={() => setConfirmDelete(session)}
            />
          ))}
        </section>
      ))}
      {state === 'ready' && hasMore && (
        <div className="history-more">
          <button type="button" className="secondary-action" onClick={loadMore} disabled={moreState === 'loading'}>
            {moreState === 'loading' ? 'Loading…' : 'Load older sessions'}
          </button>
          {moreState === 'error' && <p className="profile-feedback">Older sessions could not load. Try again.</p>}
        </div>
      )}
      {confirmDelete && (
        <ConfirmSheet
          danger
          title="Delete this workout?"
          body={`${confirmDelete.split_day || 'This workout'} will be permanently removed from ${confirmDelete.pending ? 'this device' : 'your training history'}.`}
          confirmLabel="Delete workout"
          onConfirm={() => performDelete(confirmDelete)}
          onCancel={() => setConfirmDelete(null)}
        />
      )}
      {dialog}
    </div>
  );
}

function formatSetSummary(set) {
  const parts = [`${set.is_warmup ? 'W ' : ''}${set.weight_kg ?? 0} kg × ${set.reps ?? 0}`];
  if (set.rpe != null) parts.push(`RPE ${set.rpe}`);
  if (set.rir != null) parts.push(`${set.rir} RIR`);
  return parts.join(' ');
}

function SessionRow({ session, open, toggle, onRepeat, onDelete }) {
  const exercises = [...(session.session_exercises || [])].sort((a, b) => (a.order_index || 0) - (b.order_index || 0));
  const volume = sessionVolume(session);
  return (
    <article id={`history-session-${session.id}`} className={`history-session ${open ? 'is-open' : ''}`}>
      <button type="button" className="history-session-top" onClick={toggle} aria-expanded={open}>
        <div>
          <p>
            {session.split_type || 'Workout'} · {session.duration_minutes ? `${session.duration_minutes} min` : 'Session'}
            {session.pending ? ' · not synced' : ''}
          </p>
          <h2>{session.split_day || 'Training day'}</h2>
          <span>{exercises.length} movements · {kg(volume)} kg volume</span>
        </div>
        <div className="session-disclosure">
          {open ? <ChevronDown size={19} /> : <ChevronRight size={19} />}
        </div>
      </button>

      {open && (
        <div className="history-detail">
          {session.notes && <p className="history-session-note">{session.notes}</p>}
          {exercises.length ? (
            exercises.map((item) => (
              <div className="history-exercise" key={item.id}>
                <ExerciseVisual name={item.exercises?.name} muscle={item.exercises?.muscle_group} compact />
                <div>
                  <h3>{item.exercises?.name || 'Exercise'}</h3>
                  <p>
                    {[...(item.sets || [])]
                      .sort((a, b) => (a.set_number ?? 0) - (b.set_number ?? 0))
                      .filter((set) => set.completed === true)
                      .map(formatSetSummary)
                      .join('  ·  ') || 'No completed sets'}
                  </p>
                  {item.notes && <small className="history-exercise-note">{item.notes}</small>}
                </div>
              </div>
            ))
          ) : (
            <p className="quiet-state">No exercise detail was recorded for this session.</p>
          )}
          <div className="history-row-actions">
            {exercises.length > 0 && (
              <button type="button" className="text-action" onClick={onRepeat}>
                <Copy size={14} /> Repeat workout
              </button>
            )}
            <button type="button" className="text-action is-danger" onClick={onDelete}>
              <Trash2 size={14} /> Delete
            </button>
          </div>
        </div>
      )}
    </article>
  );
}

function HistorySkeleton() {
  return (
    <div className="history-skeleton" aria-label="Loading training history">
      <span /><span /><span />
    </div>
  );
}
