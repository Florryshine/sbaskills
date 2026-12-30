'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { toast, Toaster } from 'sonner';
import { api, describeError } from '@/lib/community/client';
import { Modal, Spinner, EmptyState } from '@/components/community/ui';

export default function AdminCommunityPage() {
  const [communities, setCommunities] = useState(null);
  const [stats, setStats] = useState(null);
  const [reports, setReports] = useState([]);
  const [createOpen, setCreateOpen] = useState(false);
  const [jobsBusy, setJobsBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const [c, s, r] = await Promise.all([api.get('/api/admin/community/communities'), api.get('/api/admin/community/stats'), api.get('/api/admin/community/reports?status=open')]);
      setCommunities(c.communities || []); setStats(s.stats || {}); setReports(r.reports || []);
    } catch (error) { toast.error(describeError(error)); setCommunities([]); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const processJobs = async () => { setJobsBusy(true); try { const data = await api.post('/api/admin/community/jobs', {}); toast.success(`Processed ${data.results.length} notification job(s)`); } catch (error) { toast.error(describeError(error)); } finally { setJobsBusy(false); } };

  if (communities === null) return <div className="flex justify-center py-20"><Spinner /></div>;

  return (
    <div className="space-y-6">
      <div className="bg-white rounded-2xl p-6 shadow-sm border">
        <Link href="/admin/dashboard" className="text-sm text-brand-blue underline">← Back to Admin</Link>
        <div className="mt-2 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-2xl font-extrabold text-brand-blue">Community</h1>
            <p className="text-sm text-gray-500">Communities, membership, moderation reports, live sessions and engagement.</p>
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={processJobs} disabled={jobsBusy} className="rounded-full border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 disabled:opacity-50">{jobsBusy ? 'Processing…' : 'Run notification jobs'}</button>
            <button type="button" onClick={() => setCreateOpen(true)} className="rounded-full bg-brand-blue px-4 py-2 text-sm font-bold text-white">+ New community</button>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {[
          ['Communities', stats?.communities], ['Active members', stats?.members], ['Messages (7d)', stats?.messages7], ['Messages (30d)', stats?.messages30], ['Open reports', stats?.openReports],
          ['Moderators', stats?.moderators], ['Live upcoming', stats?.liveUpcoming], ['Live ended', stats?.liveEnded], ['Recordings ready', stats?.sessionsWithRecording],
        ].map(([label, value]) => (
          <div key={label} className="rounded-2xl border border-slate-200 bg-white p-4">
            <p className="text-2xl font-extrabold text-brand-dark">{value ?? '–'}</p>
            <p className="text-xs font-semibold text-slate-500">{label}</p>
          </div>
        ))}
      </div>

      <div className="bg-white rounded-2xl shadow-sm border overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-100"><h2 className="font-bold text-brand-dark">Communities</h2></div>
        {communities.length === 0 ? <EmptyState icon=" empty" title="No communities" /> : (
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead className="bg-slate-50 text-left text-xs font-bold uppercase tracking-wide text-slate-500"><tr><th className="px-6 py-3">Community</th><th className="px-6 py-3">Kind</th><th className="px-6 py-3">Join</th><th className="px-6 py-3 text-right">Members</th><th className="px-6 py-3 text-right">Pending</th><th className="px-6 py-3">Status</th><th className="px-6 py-3"></th></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {communities.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-50">
                    <td className="px-6 py-3"><span className="mr-2">{c.emoji}</span><span className="font-semibold text-slate-800">{c.name}</span><span className="ml-2 text-xs text-slate-400">/{c.slug}</span></td>
                    <td className="px-6 py-3 capitalize text-slate-600">{c.kind}</td>
                    <td className="px-6 py-3 capitalize text-slate-600">{c.join_policy === 'approval' ? 'By approval' : 'Open'}</td>
                    <td className="px-6 py-3 text-right font-semibold">{c.member_count}</td>
                    <td className="px-6 py-3 text-right">{c.pending_count}</td>
                    <td className="px-6 py-3">{c.is_archived ? <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-500">Archived</span> : <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700">Active</span>}</td>
                    <td className="px-6 py-3 text-right"><Link href={`/admin/community/${c.id}`} className="text-sm font-bold text-brand-blue">Manage →</Link></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="bg-white rounded-2xl shadow-sm border overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-100"><h2 className="font-bold text-brand-dark">Open moderation reports</h2></div>
        {reports.length === 0 ? <EmptyState icon="✅" title="No open reports" /> : (
          <ul className="divide-y divide-slate-100">
            {reports.map((report) => (
              <li key={report.id} className="flex flex-col gap-1 px-6 py-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0 text-sm">
                  <span className="rounded-full bg-red-50 px-2 py-0.5 text-xs font-bold capitalize text-red-700">{report.reason.replace('_', ' ')}</span>
                  <span className="ml-2 text-slate-600">{report.community?.name}</span>
                  {report.message && <p className="mt-1 truncate text-slate-500"><b>{report.message.author_name}:</b> {report.message.content || '(attachment)'}</p>}
                </div>
                <div className="flex gap-2 text-xs">
                  <button type="button" onClick={async () => { try { await api.post(`/api/admin/community/reports/${report.id}`, { resolve: true }); toast.success('Resolved'); load(); } catch (error) { toast.error(describeError(error)); } }} className="rounded-full bg-brand-blue px-3 py-1.5 font-bold text-white">Resolve</button>
                  <button type="button" onClick={async () => { try { await api.post(`/api/admin/community/reports/${report.id}`, { resolve: false }); toast.success('Dismissed'); load(); } catch (error) { toast.error(describeError(error)); } }} className="rounded-full bg-slate-100 px-3 py-1.5 font-semibold text-slate-700">Dismiss</button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      {createOpen && <CreateCommunityModal onClose={() => setCreateOpen(false)} onCreated={() => { setCreateOpen(false); load(); }} />}
      <Toaster richColors position="top-center" />
    </div>
  );
}

function CreateCommunityModal({ onClose, onCreated }) {
  const [form, setForm] = useState({ name: '', slug: '', description: '', emoji: '📚', kind: 'subject', joinPolicy: 'open', autoJoinNewStudents: false });
  const [busy, setBusy] = useState(false);
  const set = (key) => (event) => setForm((f) => ({ ...f, [key]: event.target.type === 'checkbox' ? event.target.checked : event.target.value }));
  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    try { await api.post('/api/admin/community/communities', form); toast.success('Community created'); onCreated(); }
    catch (error) { toast.error(describeError(error)); }
    finally { setBusy(false); }
  };
  return (
    <Modal open onClose={onClose} title="New community" footer={<div className="flex justify-end gap-2"><button type="button" onClick={onClose} className="rounded-full bg-slate-100 px-4 py-2 text-sm font-semibold">Cancel</button><button type="button" disabled={busy} onClick={submit} className="rounded-full bg-brand-blue px-4 py-2 text-sm font-bold text-white disabled:opacity-50">Create</button></div>}>
      <div className="space-y-3 text-sm">
        <label className="block"><span className="font-semibold text-slate-700">Emoji</span><input value={form.emoji} onChange={set('emoji')} maxLength={4} className="mt-1 w-20 rounded-xl border border-slate-300 px-3 py-2 text-center text-xl" /></label>
        <label className="block"><span className="font-semibold text-slate-700">Name</span><input value={form.name} onChange={set('name')} required minLength={2} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2" placeholder="Further Mathematics" /></label>
        <label className="block"><span className="font-semibold text-slate-700">Link (slug)</span><input value={form.slug} onChange={set('slug')} placeholder="further-mathematics (optional — generated from the name)" className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2" /></label>
        <label className="block"><span className="font-semibold text-slate-700">Description</span><textarea value={form.description} onChange={set('description')} maxLength={500} rows={2} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2" /></label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block"><span className="font-semibold text-slate-700">Kind</span>
            <select value={form.kind} onChange={set('kind')} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2">{['subject', 'course', 'cohort', 'general'].map((k) => <option key={k} value={k} className="capitalize">{k}</option>)}</select></label>
          <label className="block"><span className="font-semibold text-slate-700">Joining</span>
            <select value={form.joinPolicy} onChange={set('joinPolicy')} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2"><option value="open">Open — anyone can join</option><option value="approval">By moderator approval</option></select></label>
        </div>
        <label className="flex items-center gap-2 text-slate-700"><input type="checkbox" checked={form.autoJoinNewStudents} onChange={set('autoJoinNewStudents')} className="accent-brand-blue" /> Automatically join every new student</label>
      </div>
    </Modal>
  );
}
