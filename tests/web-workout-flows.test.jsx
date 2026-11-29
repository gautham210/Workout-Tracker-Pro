import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { useState } from 'react';
import Sheet from '../src/product/Sheet';
import Counter from '../src/product/react-bits/Counter';
import ImportExperience from '../src/product/ImportExperience';
import LoginExperience from '../src/product/LoginExperience';
import { clearDraft, readDraft, writeDraft, buildExercise, buildWorkoutGraph, isValidCompletedSetInput } from '../src/product/workoutDraft';

const { useAuthMock } = vi.hoisted(() => ({ useAuthMock: vi.fn() }));
vi.mock('../src/context/AuthContext', () => ({ useAuth: useAuthMock }));

const { resetPasswordForEmail, signInWithPassword, signUp, resend, updateUser } = vi.hoisted(() => ({
  resetPasswordForEmail: vi.fn(),
  signInWithPassword: vi.fn(),
  signUp: vi.fn(),
  resend: vi.fn(),
  updateUser: vi.fn(),
}));
vi.mock('../src/lib/supabase', () => ({
  supabase: {
    auth: {
      resetPasswordForEmail,
      signInWithPassword,
      signUp,
      resend,
      updateUser,
    },
  },
}));

const { apiPost } = vi.hoisted(() => ({ apiPost: vi.fn() }));
vi.mock('../src/lib/api', () => ({ authenticatedApiPost: apiPost }));

const { getExerciseCatalog } = vi.hoisted(() => ({ getExerciseCatalog: vi.fn() }));
vi.mock('../src/product/trainingData', () => ({ getExerciseCatalog }));

const { sendWorkoutGraph } = vi.hoisted(() => ({ sendWorkoutGraph: vi.fn() }));
vi.mock('../src/product/workoutSync', () => ({ sendWorkoutGraph }));

vi.mock('../src/product/useDraftHandoff', () => ({
  default: () => ({ request: vi.fn(), dialog: null }),
}));

vi.mock('react-router-dom', () => ({
  useNavigate: () => () => {},
  Link: ({ children, to }) => <a href={to}>{children}</a>,
}));

vi.mock('../src/product/ExerciseVisual', () => ({ default: () => <span /> }));

beforeEach(() => {
  localStorage.clear();
  useAuthMock.mockReturnValue({
    user: { id: 'user-1', email: 'athlete@example.com' },
    passwordRecovery: false,
    clearPasswordRecovery: vi.fn(),
  });
  apiPost.mockReset();
  getExerciseCatalog.mockReset().mockResolvedValue([
    { id: 'ex-bench', name: 'Barbell Bench Press', slug: 'barbell-bench-press', muscle_group: 'Chest' },
  ]);
  resetPasswordForEmail.mockReset().mockResolvedValue({ error: null });
});

describe('Sheet accessibility and focus restoration', () => {
  it('closes on Escape and restores focus to the trigger button', () => {
    function Harness() {
      const [open, setOpen] = useState(false);
      return (
        <div>
          <button type="button" onClick={() => setOpen(true)}>Open sheet</button>
          {open && (
            <Sheet ariaLabel="Sample sheet" onClose={() => setOpen(false)}>
              <button type="button">Inside action</button>
            </Sheet>
          )}
        </div>
      );
    }

    render(<Harness />);
    const trigger = screen.getByRole('button', { name: 'Open sheet' });
    trigger.focus();
    fireEvent.click(trigger);

    expect(screen.getByRole('dialog', { name: 'Sample sheet' })).toBeTruthy();
    expect(document.activeElement?.textContent).toBe('Inside action');

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });
});

describe('Counter accessible representation', () => {
  it('exposes a single sr-only numeric readout', () => {
    const { container } = render(<Counter value={1450} />);
    const srOnly = container.querySelectorAll('.sr-only');
    expect(srOnly.length).toBe(1);
    expect(srOnly[0].textContent).toBe((1450).toLocaleString());
  });
});

describe('ImportExperience ambiguous formatting', () => {
  it('formats ambiguous exercise objects cleanly instead of rendering [object Object]', async () => {
    apiPost.mockResolvedValue({
      split: 'Push',
      date: '2026-03-04',
      source: 'ai',
      ambiguous: [{ raw: 'Press 40x8', options: ['Overhead Press', 'Bench Press'] }],
      exercises: [{ name: 'Barbell Bench Press', sets: [{ weight_kg: 60, reps: 8 }] }],
    });

    render(<ImportExperience />);
    const textarea = await screen.findByLabelText('Paste a workout log');
    const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set;
    setter.call(textarea, 'Press 40x8\nBench press 60x8');
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
    fireEvent.click(screen.getByRole('button', { name: /Parse workout/i }));

    await screen.findByDisplayValue('Barbell Bench Press');
    expect(screen.getByText(/Press 40x8 \(Overhead Press \/ Bench Press\)/)).toBeTruthy();
    expect(document.body.textContent).not.toContain('[object Object]');
  });
});

describe('LoginExperience password recovery & reset request', () => {
  it('submits resetPasswordForEmail from Forgot your password mode', async () => {
    render(<LoginExperience />);
    fireEvent.click(screen.getByRole('button', { name: /Forgot your password\?/i }));

    const emailInput = screen.getByPlaceholderText('you@example.com');
    fireEvent.change(emailInput, { target: { value: 'athlete@example.com' } });
    fireEvent.submit(emailInput.closest('form'));

    await waitFor(() => expect(resetPasswordForEmail).toHaveBeenCalledTimes(1));
    expect(resetPasswordForEmail).toHaveBeenCalledWith(
      'athlete@example.com',
      expect.objectContaining({ redirectTo: expect.stringContaining('/login') }),
    );
    expect(await screen.findByRole('status')).toBeTruthy();
  });
});

describe('Workout draft isolation and cleanup', () => {
  it('isolates drafts per user account and clears empty drafts cleanly', () => {
    writeDraft('user-a', {
      phase: 'build',
      activeIndex: 0,
      startedAt: null,
      graphId: null,
      title: 'Push A',
      planNotes: '',
      sessionExercises: [{ exercise: { id: 'ex-bench', name: 'Barbell Bench Press' }, sets: [{ id: 's1', weight_kg: '60', reps: '8', completed: true }] }],
    });

    expect(readDraft('user-b')).toBeNull();
    expect(readDraft('user-a')?.title).toBe('Push A');

    clearDraft('user-a');
    expect(readDraft('user-a')).toBeNull();
  });

  it('real clearUserLocalCaches removes all user caches while preserving pending sync and optional keepDraft', async () => {
    const { clearUserLocalCaches } = await vi.importActual('../src/lib/api');
    localStorage.setItem('wtp_profile_u1', '{"name":"A"}');
    localStorage.setItem('wtp_workout_draft_v2_u1', '{"userId":"u1","sessionExercises":[]}');
    localStorage.setItem('wtp_coach_v1_u1', '[{"role":"user","content":"hi"}]');
    localStorage.setItem('wtp_nutritionist_v1_u1', '[{"role":"user","content":"meal"}]');
    localStorage.setItem('wtp_pending_sync_v1_u1', '[{"id":"g1","graph":{"id":"g1"}}]');
    localStorage.setItem('wtp_profile_u2', '{"name":"B"}');

    clearUserLocalCaches('u1', { keepDraft: true });
    expect(localStorage.getItem('wtp_profile_u1')).toBeNull();
    expect(localStorage.getItem('wtp_coach_v1_u1')).toBeNull();
    expect(localStorage.getItem('wtp_nutritionist_v1_u1')).toBeNull();
    expect(localStorage.getItem('wtp_workout_draft_v2_u1')).toBeTruthy();
    expect(localStorage.getItem('wtp_pending_sync_v1_u1')).toBeTruthy();
    expect(localStorage.getItem('wtp_profile_u2')).toBe('{"name":"B"}');

    clearUserLocalCaches('u1', { keepDraft: false });
    expect(localStorage.getItem('wtp_workout_draft_v2_u1')).toBeNull();
    expect(localStorage.getItem('wtp_pending_sync_v1_u1')).toBeTruthy();
  });

  it('enforces Postgres set bounds and preserves planNotes fallback in buildWorkoutGraph', () => {
    expect(isValidCompletedSetInput('1000', '500')).toBe(true);
    expect(isValidCompletedSetInput('1001', '8')).toBe(false);
    expect(isValidCompletedSetInput('60', '501')).toBe(false);
    expect(isValidCompletedSetInput('60', '8.5')).toBe(false);
    expect(isValidCompletedSetInput('Infinity', '8')).toBe(false);

    const ex = buildExercise({ id: 'ex-1', name: 'Bench Press', muscle_group: 'Chest' }, { sets: 2, notes: 'Pause 1s on chest' });
    ex.sets[0] = { ...ex.sets[0], weight_kg: '80', reps: '8', completed: true };
    ex.sets[1] = { ...ex.sets[1], weight_kg: '1200', reps: '8', completed: true };

    const graph = buildWorkoutGraph({
      graphId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      exercises: [ex],
      startedAt: Date.now() - 600_000,
      title: 'Push',
    });
    expect(graph.exercises).toHaveLength(1);
    expect(graph.exercises[0].notes).toBe('Pause 1s on chest');
    expect(graph.exercises[0].sets).toHaveLength(1);
    expect(graph.exercises[0].sets[0].weight_kg).toBe(80);
  });
});

describe('HoldButton accessible finish confirmation fallback', () => {
  it('invokes onTap immediately on Enter so keyboard and screen-reader users need not time-hold', async () => {
    const HoldButton = (await import('../src/product/react-bits/HoldButton')).default;
    const onHold = vi.fn();
    const onTap = vi.fn();
    render(<HoldButton onHold={onHold} onTap={onTap}>Hold to finish</HoldButton>);
    const btn = screen.getByRole('button', { name: /Hold to finish/i });
    fireEvent.keyDown(btn, { key: 'Enter' });
    expect(onTap).toHaveBeenCalledTimes(1);
    expect(onHold).not.toHaveBeenCalled();
  });
});
