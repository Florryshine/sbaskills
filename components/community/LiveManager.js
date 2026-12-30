'use client';

import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { api, describeError } from '@/lib/community/client';
import { Spinner, EmptyState, Modal, Avatar } from './ui';

const STATUS_STYLE = {
  scheduled: 'bg-blue-50 text-blue-700',
  live: 'bg-red-50 text-red-700',
  ended: 'bg-slate-100 text-slate-600',
  cancelled: 'bg-slate-100 text-slate-500 line-through',
};

/** Schedule and run live audio sessions. Used by tutors (/tutor/live) and admins. */
export function LiveManager({ communities, defaultCommunityId }) {
  const [communityId, setCommunityId] = useState(defaultCommunityId || communities[0]?.id || '');
  const [sessions, setSessions] = useState(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [attendance, setAttendance] = useState(null);
  const [busy, setBusy] = useState('');

  const load = useCallback(async () => {
    if (!communityId) return;
    try { const data = await api.get(`/api/community/live?communityId=${communityId}`); setSessions(data.sessions || []); }
    catch (error) { toast.error(describeError(error)); setSessions([]); }
  }, [communityId]);
  useEffect(() => { setSessions(null); load(); const timer = setInterval(load, 30000); return () => clearInterval(timer); }, [load]);

  const run = async (key, fn, message) => {
    setBusy(key);
    try { await fn(); if (message) toast.success(message); await load(); }
    catch (error) { toast.error(describeError(error)); }
    finally { setBusy(''); }
  };
  const setStatus = (session, status) => run(`${session.id}-${status}`, async () => { await api.post(`/api/community/live/manage/${session.id}/status`, { status }); }, status === 'live' ? 'You are live!' : 'Session updated');
  const openAttendance = async (session) => {
    setBusy(session.id);
    try { const data = await api.get(`/api/community/live/${session.id}/attendance`); setAttendance({ session, rows: data.attendance || [] }); }
    catch (error) { toast.error(describeError(error)); }
    finally { setBusy(''); }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2">
          <label htmlFor="live-community" className="text-sm font-semibold text-slate-600">Community</label>
          <select id="live-community" value={communityId} onChange={(event) => setCommunityId(event.target.value)} className="rounded-xl border border-slate-300 px-3 py-2 text-sm">
            {communities.map((c) => <option key={c.id} value={c.id}>{c.emoji} {c.name}</option>)}
          </select>
        </div>
        <button type="button" onClick={() => setCreateOpen(true)} className="rounded-full bg-brand-blue px-4 py-2 text-sm font-bold text-white">+ Schedule live session</button>
      </div>

      {sessions === null ? <div className="flex justify-center py-10"><Spinner /></div> : sessions.length === 0 ? <EmptyState icon="🔴" title="No live sessions yet" hint="Schedule one, then press “Go live” when you are ready to teach." /> : (
        <ul className="space-y-3">
          {sessions.map((session) => (
            <li key={session.id} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-soft">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2 text-base font-extrabold text-brand-dark">{session.title} <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold uppercase ${STATUS_STYLE[session.status]}`}>{session.status}</span></p>
                  <p className="mt-1 text-sm text-slate-600">{session.description}</p>
                  <p className="mt-1 text-xs text-slate-500">{new Date(session.starts_at).toLocaleString('en-NG', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })} · {session.scheduled_minutes} min · up to {session.listener_cap} listeners · host: {session.host_name}</p>
                  <p className="text-xs text-slate-500">Attended: {session.total_attendees} · Peak listeners: {session.peak_listeners} · Recording: {session.recording_status}</p>
                </div>
                <div className="flex flex-wrap gap-2 text-sm">
                  {session.status === 'scheduled' && <button type="button" disabled={Boolean(busy)} onClick={() => setStatus(session, 'live')} className="rounded-full bg-red-600 px-4 py-2 font-bold text-white disabled:opacity-50">🔴 Go live</button>}
                  {session.status === 'scheduled' && <button type="button" disabled={Boolean(busy)} onClick={() => setStatus(session, 'cancelled')} className="rounded-full bg-slate-100 px-4 py-2 font-semibold text-slate-700 disabled:opacity-50">Cancel</button>}
                  {session.status === 'live' && <a href={`/community/live/${session.id}`} className="rounded-full bg-brand-blue px-4 py-2 font-bold text-white">Open room</a>}
                  {session.status === 'live' && <button type="button" disabled={Boolean(busy)} onClick={() => setStatus(session, 'ended')} className="rounded-full bg-slate-800 px-4 py-2 font-bold text-white disabled:opacity-50">End session</button>}
                  {session.status === 'ended' && session.recording_url && <a href={session.recording_url} target="_blank" rel="noopener noreferrer" className="rounded-full bg-slate-100 px-4 py-2 font-semibold text-slate-700">▶ Recording</a>}
                  {session.status !== 'scheduled' && <button type="button" disabled={Boolean(busy)} onClick={() => openAttendance(session)} className="rounded-full border border-slate-200 px-4 py-2 font-semibold text-slate-700 disabled:opacity-50">Attendance</button>}
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}

      {createOpen && <CreateSessionModal communities={communities} defaultCommunityId={communityId} onClose={() => setCreateOpen(false)} onCreated={async () => { setCreateOpen(false); await load(); }} />}
      {attendance && (
        <Modal open onClose={() => setAttendance(null)} title={`Attendance — ${attendance.session.title}`}>
          <p className="mb-2 text-xs text-slate-500">{attendance.rows.length} attendees · peak {attendance.session.peak_listeners} listeners</p>
          {attendance.rows.length === 0 ? <p className="text-sm text-slate-500">No attendance recorded yet.</p> : (
            <ul className="max-h-80 space-y-1 overflow-y-auto text-sm">
              {attendance.rows.map((row) => (
                <li key={row.user_id} className="flex items-center gap-2 rounded-lg px-2 py-1 hover:bg-slate-50">
                  <Avatar name={row.user_name} size={24} />
                  <span className="min-w-0 flex-1 truncate font-semibold text-slate-700">{row.user_name}</span>
                  <span className="text-xs text-slate-500">{Math.floor(row.seconds_listened / 60)} min</span>
                  {row.was_speaker && <span className="text-[10px] font-bold uppercase text-purple-600">Speaker</span>}
                </li>
              ))}
            </ul>
          )}
        </Modal>
      )}
    </div>
  );
}

function CreateSessionModal({ communities, defaultCommunityId, onClose, onCreated }) {
  const [form, setForm] = useState({ communityId: defaultCommunityId, title: '', description: '', startsAt: '', scheduledMinutes: 60, listenerCap: 200, maxSpeakers: 6, notify: false });
  const [busy, setBusy] = useState(false);
  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    try { await api.post('/api/community/live/manage', form); toast.success('Live session scheduled'); onCreated(); }
    catch (error) { toast.error(describeError(error)); }
    finally { setBusy(false); }
  };
  const set = (key) => (event) => setForm((f) => ({ ...f, [key]: event.target.type === 'checkbox' ? event.target.checked : event.target.value }));
  return (
    <Modal open onClose={onClose} title="Schedule a live session" footer={<div className="flex justify-end gap-2"><button type="button" onClick={onClose} className="rounded-full bg-slate-100 px-4 py-2 text-sm font-semibold">Cancel</button><button type="button" disabled={busy} onClick={submit} className="rounded-full bg-brand-blue px-4 py-2 text-sm font-bold text-white disabled:opacity-50">{busy ? 'Saving…' : 'Schedule'}</button></div>}>
      <div className="space-y-3 text-sm">
        <label className="block"><span className="font-semibold text-slate-700">Community</span>
          <select value={form.communityId} onChange={set('communityId')} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2">{communities.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
        <label className="block"><span className="font-semibold text-slate-700">Title</span>
          <input value={form.title} onChange={set('title')} required minLength={3} maxLength={120} placeholder="e.g. WAEC Physics: Waves and Sound" className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2" /></label>
        <label className="block"><span className="font-semibold text-slate-700">Description (optional)</span>
          <textarea value={form.description} onChange={set('description')} maxLength={1000} rows={2} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2" /></label>
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="block"><span className="font-semibold text-slate-700">Starts at</span>
            <input type="datetime-local" value={form.startsAt} onChange={set('startsAt')} required className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2" /></label>
          <label className="block"><span className="font-semibold text-slate-700">Duration (min)</span>
            <input type="number" min={5} max={480} value={form.scheduledMinutes} onChange={set('scheduledMinutes')} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2" /></label>
          <label className="block"><span className="font-semibold text-slate-700">Listener cap</span>
            <input type="number" min={2} max={1000} value={form.listenerCap} onChange={set('listenerCap')} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2" /></label>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block"><span className="font-semibold text-slate-700">Max student speakers</span>
            <input type="number" min={1} max={20} value={form.maxSpeakers} onChange={set('maxSpeakers')} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2" /></label>
          <label className="flex items-center gap-2 self-end pb-2 text-slate-700"><input type="checkbox" checked={form.notify} onChange={set('notify')} className="accent-brand-blue" /> Notify members who opted in</label>
        </div>
        <p className="text-xs text-slate-400">Students join as muted listeners. You approve raised hands before anyone else can speak.</p>
      </div>
    </Modal>
  );
}
