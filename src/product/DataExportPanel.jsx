import { useEffect, useRef, useState } from 'react';
import { Download } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { supabase } from '../lib/supabase';

export default function DataExportPanel() {
  const { user } = useAuth();
  const active = useRef(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  useEffect(() => () => active.current?.abort(), [user?.id]);
  const download = async () => {
    if (!user?.id || active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setBusy(true); setMessage('Preparing your data…');
    try {
      const { prepareExport } = await import('./exportData.js');
      const bytes = await prepareExport(supabase, user.id, {
        signal: controller.signal,
        onProgress: ({ records }) => setMessage(`Preparing ${records.toLocaleString()} records…`),
      });
      controller.signal.throwIfAborted();
      const url = URL.createObjectURL(new Blob([bytes], { type: 'application/zip' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = `workout-tracker-export-${new Date().toISOString().slice(0, 10)}.zip`;
      document.body.append(link); link.click(); link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      setMessage('Download requested. Keep this private archive somewhere safe.');
    } catch (error) {
      if (!controller.signal.aborted) setMessage(error.message || 'Export failed. Your data has not been changed. Try again.');
    } finally {
      if (active.current === controller) { active.current = null; setBusy(false); }
    }
  };
  return <section className="settings-section" aria-labelledby="export-heading">
    <p className="eyebrow">Your data</p><h2 id="export-heading">Take your training with you.</h2>
    <p>Download workouts, sets, notes, body measurements, meals, targets and preferences as CSV files with a format guide. Includes this browser’s pending workouts and draft separately. No AI or subscription required.</p>
    <p className="settings-note">Requires a connection for server history. Other devices’ unsynced records are not included. Avoid editing on another device while exporting. The archive contains private health data.</p>
    <button className="primary-action" type="button" onClick={download} disabled={busy || !user?.id}><Download size={16} />{busy ? 'Preparing export…' : 'Export my data'}</button>
    {busy && <button type="button" className="text-action" onClick={() => { active.current?.abort(); setMessage('Export cancelled. Nothing was changed.'); }}>Cancel export</button>}
    {message && <p role="status" aria-live="polite">{message}</p>}
  </section>;
}
