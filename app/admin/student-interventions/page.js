'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';

const FILTERS = [
  { value: 'all', label: 'All open' },
  { value: 'weak_topic', label: 'Weak topics' },
  { value: 'inactivity', label: 'Inactive' },
  { value: 'onboarding', label: 'Onboarding' },
  { value: 'unfinished_quiz', label: 'Unfinished quizzes' },
];

function dateLabel(value) {
  if (!value) return 'No date recorded';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'No date recorded' : date.toLocaleString('en-NG', { dateStyle: 'medium', timeStyle: 'short' });
}

export default function StudentInterventionsPage() {
  const [data, setData] = useState(null);
  const [filter, setFilter] = useState('all');
  const [notes, setNotes] = useState({});
  const [loading, setLoading] = useState(true);
  const [savingKey, setSavingKey] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await fetch('/api/admin/student-interventions', { cache: 'no-store' });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'Could not load the intervention queue.');
      setData(payload);
    } catch (err) {
      setError(err.message || 'Could not load the intervention queue.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const filtered = useMemo(() => (data?.interventions || []).filter(item => filter === 'all' || item.signal_type === filter), [data, filter]);

  async function updateStatus(item, status) {
    const key = item.student_id + ':' + item.signal_key;
    setSavingKey(key);
    setError('');
    try {
      const response = await fetch('/api/admin/student-interventions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          student_id: item.student_id,
          signal_key: item.signal_key,
          signal_type: item.signal_type,
          status,
          notes: notes[key] ?? item.log?.notes ?? '',
        }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'Could not save the follow-up action.');
      await load();
    } catch (err) {
      setError(err.message || 'Could not save the follow-up action.');
    } finally {
      setSavingKey('');
    }
  }

  const counts = data?.counts || {};

  return <div className="space-y-6">
    <section className="rounded-2xl border border-slate-100 bg-white p-5 shadow-sm sm:p-6">
      <p className="text-xs font-bold uppercase tracking-widest text-brand-yellow">Student success operations</p>
      <div className="mt-1 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-brand-blue">Student Intervention Queue</h1>
          <p className="mt-1 max-w-2xl text-sm text-slate-500">Find students who need help, record who has been contacted, and track whether the issue was resolved. A notification sent is not the same as a student helped.</p>
        </div>
        <button onClick={load} disabled={loading} className="rounded-xl border px-4 py-2 text-sm font-bold disabled:opacity-50">{loading ? 'Refreshing…' : 'Refresh queue'}</button>
      </div>
      <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
        {[
          ['Active students', counts.active_students ?? '—'],
          ['Open interventions', counts.open_interventions ?? '—'],
          ['Weak topics', counts.weak_topics ?? '—'],
          ['Inactive students', counts.inactive_students ?? '—'],
          ['Unfinished quizzes', counts.unfinished_quizzes ?? '—'],
        ].map(([label, value]) => <div key={label} className="rounded-xl bg-slate-50 p-4"><p className="text-2xl font-black text-brand-blue">{value}</p><p className="mt-1 text-xs text-slate-500">{label}</p></div>)}
      </div>
      <div className="mt-5 flex flex-wrap gap-2">
        {FILTERS.map(item => <button key={item.value} onClick={() => setFilter(item.value)} className={'rounded-full border px-3 py-2 text-xs font-bold ' + (filter === item.value ? 'border-brand-blue bg-brand-blue text-white' : 'border-slate-200 text-slate-600 hover:border-brand-blue')}>{item.label}</button>)}
      </div>
      {data?.generated_at && <p className="mt-3 text-xs text-slate-400">Queue generated {dateLabel(data.generated_at)}</p>}
      {error && <div role="alert" className="mt-4 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div>}
    </section>

    {loading && !data ? <div className="rounded-2xl border bg-white p-10 text-center text-slate-500">Loading students who need attention…</div>
      : !filtered.length ? <div className="rounded-2xl border border-dashed bg-white p-10 text-center"><p className="text-xl font-extrabold text-brand-blue">No open interventions in this view.</p><p className="mt-2 text-sm text-slate-500">Resolved and dismissed items are hidden. Refresh after the next student activity update.</p></div>
      : <section className="space-y-3">
        {filtered.map(item => {
          const key = item.student_id + ':' + item.signal_key;
          const student = item.student || {};
          const status = item.log?.status || 'open';
          return <article key={key} className="rounded-2xl border border-slate-100 bg-white p-5 shadow-sm">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="font-extrabold text-slate-900">{student.full_name || student.email || 'Unnamed student'}</h2>
                  <span className={'rounded-full px-2.5 py-1 text-[11px] font-extrabold uppercase ' + (item.priority === 'high' ? 'bg-red-50 text-red-700' : item.priority === 'medium' ? 'bg-amber-50 text-amber-700' : 'bg-slate-100 text-slate-600')}>{item.priority} priority</span>
                  <span className="rounded-full bg-blue-50 px-2.5 py-1 text-[11px] font-bold text-blue-700">{status.replace('_', ' ')}</span>
                </div>
                <p className="mt-1 text-xs text-slate-500">{student.email || 'No email'} {student.phone ? ' • ' + student.phone : ''}</p>
                <p className="mt-3 font-bold text-brand-blue">{item.title}</p>
                <p className="mt-1 text-sm text-slate-600">{item.detail}</p>
                <p className="mt-2 text-xs text-slate-400">Signal date: {dateLabel(item.created_at)}</p>
                {item.action_url && <Link href={item.action_url} className="mt-2 inline-block text-xs font-bold text-brand-blue underline">Open recommended practice</Link>}
              </div>
            </div>
            <div className="mt-4 grid gap-3 md:grid-cols-[1fr_auto] md:items-end">
              <label className="block">
                <span className="mb-1 block text-xs font-bold text-slate-500">Follow-up notes</span>
                <textarea rows={2} maxLength={2000} value={notes[key] ?? item.log?.notes ?? ''} onChange={event => setNotes(previous => ({ ...previous, [key]: event.target.value }))} placeholder="Who contacted the student? What did they say? What is the next action?" className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-brand-blue" />
              </label>
              <div className="flex flex-wrap gap-2">
                <button disabled={savingKey === key} onClick={() => updateStatus(item, 'contacted')} className="rounded-lg border border-blue-200 px-3 py-2 text-xs font-bold text-blue-700 disabled:opacity-50">Contacted</button>
                <button disabled={savingKey === key} onClick={() => updateStatus(item, 'resolved')} className="rounded-lg bg-brand-blue px-3 py-2 text-xs font-bold text-white disabled:opacity-50">Resolved</button>
                <button disabled={savingKey === key} onClick={() => updateStatus(item, 'dismissed')} className="rounded-lg border px-3 py-2 text-xs font-bold text-slate-500 disabled:opacity-50">Dismiss</button>
              </div>
            </div>
            {item.log?.contacted_at && <p className="mt-2 text-xs text-slate-400">Last marked contacted: {dateLabel(item.log.contacted_at)}</p>}
          </article>;
        })}
      </section>}
  </div>;
}
