import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import DataImportPanel from '../src/product/DataImportPanel';

const fixture = vi.hoisted(() => ({ user: { id: 'a' }, preview: vi.fn(), commit: vi.fn(), catalog: vi.fn() }));
vi.mock('../src/context/AuthContext', () => ({ useAuth: () => ({ user: fixture.user }) }));
vi.mock('../src/lib/supabase', () => ({ supabase: {} }));
vi.mock('../src/product/trainingData', () => ({ getExerciseCatalog: (...args) => fixture.catalog(...args) }));
vi.mock('../src/product/importWorkouts.js', () => ({ previewImport: (...args) => fixture.preview(...args), commitImport: (...args) => fixture.commit(...args) }));
const csv = 'title,start_time,end_time,exercise_title,set_index,set_type,weight_kg,reps\nTest,"5 Jan 2026, 12:00","5 Jan 2026, 12:30",Bench Press,0,normal,60,8';
const upload = async (text = csv) => {
  const file = new File([text], 'synthetic.csv', { type: 'text/csv' });
  file.text = async () => text;
  await userEvent.upload(screen.getByLabelText('Workout CSV'), file);
  await userEvent.type(screen.getByLabelText('Source UTC offset in minutes'), '0');
  await userEvent.click(screen.getByRole('button', { name: 'Parse file' }));
};
describe('Settings CSV import', () => {
  beforeEach(() => {
    vi.stubEnv('VITE_ENABLE_CSV_IMPORT', 'true');
    fixture.user = { id: 'a' }; fixture.preview.mockReset(); fixture.commit.mockReset(); fixture.catalog.mockReset();
    fixture.catalog.mockResolvedValue([{ id: 'bench', name: 'Bench Press' }]);
    fixture.preview.mockResolvedValue({ userId: 'a', graphs: [{ id: 'x' }], existing: [] });
    fixture.commit.mockResolvedValue({ imported: 1, skipped: 0, failed: 0, uncertain: 0, remaining: 0, errors: [] });
  });
  afterEach(() => vi.unstubAllEnvs());
  it('does not invite users into an unverified commit path when the server gate is off', () => {
    vi.stubEnv('VITE_ENABLE_CSV_IMPORT', 'false');
    render(<MemoryRouter><DataImportPanel /></MemoryRouter>);
    expect(screen.getByText(/temporarily unavailable/i)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Parse file' })).toBeNull();
  });
  it('parses, previews, requires explicit confirmation, then displays acknowledged result and history link', async () => {
    render(<MemoryRouter><DataImportPanel /></MemoryRouter>);
    await upload(); await screen.findByText('2. Review Hevy');
    expect(fixture.commit).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Check duplicates & review' }));
    await screen.findByText('3. Confirm import');
    expect(screen.getByRole('button', { name: 'Confirm import' }).disabled).toBe(true);
    await userEvent.click(screen.getByRole('checkbox'));
    await userEvent.click(screen.getByRole('button', { name: 'Confirm import' }));
    await screen.findByText(/1 imported · 0 skipped/);
    expect(screen.getByRole('link', { name: 'Open workout history' }).getAttribute('href')).toBe('/history');
    expect(fixture.commit).toHaveBeenCalledTimes(1);
    expect(fixture.commit.mock.calls[0][3].confirmed).toBe(true);
  });
  it('does not commit on cancel or malformed file and allows recovery', async () => {
    render(<MemoryRouter><DataImportPanel /></MemoryRouter>);
    await upload('broken'); await screen.findByRole('alert');
    expect(fixture.preview).not.toHaveBeenCalled();
    await upload(); await screen.findByText('2. Review Hevy');
    await userEvent.click(screen.getByRole('button', { name: 'Cancel preview' }));
    expect(screen.queryByText('2. Review Hevy')).toBeNull(); expect(fixture.commit).not.toHaveBeenCalled();
  });
  it('account switching clears private preview and aborts outstanding work', async () => {
    const { rerender } = render(<MemoryRouter><DataImportPanel /></MemoryRouter>);
    await upload(); await screen.findByText('2. Review Hevy');
    let pendingSignal;
    fixture.preview.mockImplementation((_client, _user, _parsed, _map, _catalog, signal) => { pendingSignal = signal; return new Promise(() => {}); });
    await userEvent.click(screen.getByRole('button', { name: 'Check duplicates & review' }));
    await waitFor(() => expect(pendingSignal).toBeDefined());
    fixture.user = { id: 'b' }; rerender(<MemoryRouter><DataImportPanel /></MemoryRouter>);
    expect(pendingSignal.aborted).toBe(true);
    expect(screen.queryByText('2. Review Hevy')).toBeNull(); expect(fixture.commit).not.toHaveBeenCalled();
  });
  it('duplicate-check failure remains recoverable without writes', async () => {
    fixture.preview.mockRejectedValueOnce(new Error('Duplicate check failed. Retry.'));
    render(<MemoryRouter><DataImportPanel /></MemoryRouter>);
    await upload(); await screen.findByText('2. Review Hevy');
    await userEvent.click(screen.getByRole('button', { name: 'Check duplicates & review' }));
    await screen.findByText('Duplicate check failed. Retry.');
    await userEvent.click(screen.getByRole('button', { name: 'Check duplicates & review' }));
    await screen.findByText('3. Confirm import'); expect(fixture.commit).not.toHaveBeenCalled();
  });
});
