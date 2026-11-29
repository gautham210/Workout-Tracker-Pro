import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import DataExportPanel from '../src/product/DataExportPanel';

const fixtures = vi.hoisted(() => ({ prepare: vi.fn(), user: { id: 'a' } }));
vi.mock('../src/context/AuthContext', () => ({ useAuth: () => ({ user: fixtures.user }) }));
vi.mock('../src/lib/supabase', () => ({ supabase: {} }));
vi.mock('../src/product/exportData.js', () => ({ prepareExport: (...args) => fixtures.prepare(...args) }));

describe('Settings data export interaction', () => {
  beforeEach(() => { fixtures.prepare.mockReset(); fixtures.user = { id: 'a' }; });
  it('surfaces a recoverable failure and allows retry without reporting success', async () => {
    fixtures.prepare.mockRejectedValue(new Error('Connection lost. Try again.'));
    render(<DataExportPanel />);
    await userEvent.click(screen.getByRole('button', { name: /export my data/i }));
    await screen.findByText('Connection lost. Try again.');
    expect(screen.getByRole('button', { name: /export my data/i }).disabled).toBe(false);
    expect(screen.queryByText(/download requested/i)).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: /export my data/i }));
    await waitFor(() => expect(fixtures.prepare).toHaveBeenCalledTimes(2));
  });
  it('cancels an active export and leaves data unchanged', async () => {
    fixtures.prepare.mockImplementation((_client, _id, { signal }) => new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason));
    }));
    render(<DataExportPanel />);
    await userEvent.click(screen.getByRole('button', { name: /export my data/i }));
    await waitFor(() => expect(fixtures.prepare).toHaveBeenCalledTimes(1));
    await userEvent.click(screen.getByRole('button', { name: /cancel export/i }));
    await screen.findByText('Export cancelled. Nothing was changed.');
    await waitFor(() => expect(screen.getByRole('button', { name: /export my data/i }).disabled).toBe(false));
    expect(fixtures.prepare.mock.calls[0][2].signal.aborted).toBe(true);
  });
  it('aborts on account change', async () => {
    fixtures.prepare.mockImplementation((_client, _id, { signal }) => new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason));
    }));
    const { rerender } = render(<DataExportPanel />);
    await userEvent.click(screen.getByRole('button', { name: /export my data/i }));
    await waitFor(() => expect(fixtures.prepare).toHaveBeenCalledTimes(1));
    fixtures.user = { id: 'b' };
    rerender(<DataExportPanel />);
    expect(fixtures.prepare.mock.calls[0][2].signal.aborted).toBe(true);
  });
});
