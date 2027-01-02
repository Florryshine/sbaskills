'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { toast, Toaster } from 'sonner';
import { api, describeError } from '@/lib/community/client';
import { Spinner, EmptyState, Avatar, UnreadBadge } from '@/components/community/ui';
import { LiveManager } from '@/components/community/LiveManager';

const TABS = ['Channels', 'Members', 'Messages', 'Reports', 'Live sessions'];

export default function AdminCommunityDetailPage() {
  const { id } = useParams();
  const [community, setCommunity] = useState(null);
  const [tab, setTab] = useState('Channels');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try { const data = await api.get('/api/admin/community/communities'); setCommunity((data.communities || []).find((c) => c.id === id) || null); }
    catch (error) { toast.error(describeError(error)); }
  }, [id]);
  useEffect(() => { load(); }, [load]);

  const toggleArchive = async () => {
    setBusy(true);
    try { await api.patch(`/api/admin/community/communities/${id}`, { is_archived: !community.is_archived }); toast.success(community.is_archived ? 'Community restored' : 'Community archived'); load(); }
    catch (error) { toast.error(describeError(error)); }
    finally { setBusy(false); }
  };

  if (community === null) return <div className="flex justify-center py-20"><Spinner /></div>;
  if (!community) return <EmptyState icon="🔍" title="Community not found" action={<Link href="/admin/community" className="text-sm font-bold text-brand-blue">Back to communities</Link>} />;

  return (
    <div className="space-y-6">
      <div className="bg-white rounded-2xl p-6 shadow-sm border">
        <Link href="/admin/community" className="text-sm text-brand-blue underline">← All communities</Link>
        <div className="mt-2 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-2xl font-extrabold text-brand-blue"><span className="mr-2">{community.emoji}</span>{community.name}</h1>
            <p className="text-sm text-gray-500">{community.member_count} members · {community.pending_count} pending · {community.join_policy === 'approval' ? 'Join by approval' : 'Open joining'} · /{community.slug}</p>
          </div>
          <div className="flex flex-wrap gap-2"><button type="button" onClick={() => setTab('Live sessions')} className="rounded-full bg-red-600 px-4 py-2 text-sm font-bold text-white shadow-sm hover:bg-red-700">🔴 Manage live sessions</button><button type="button" disabled={busy} onClick={toggleArchive} className={`rounded-full px-4 py-2 text-sm font-bold text-white disabled:opacity-50 ${community.is_archived ? 'bg-emerald-600' : 'bg-slate-700'}`}>{community.is_archived ? 'Restore community' : 'Archive community'}</button></div>
        </div>
      </div>
      <div className="flex flex-wrap gap-1 rounded-2xl bg-white p-1 shadow-sm border sm:text-sm text-xs">
        {TABS.map((name) => <button key={name} type="button" onClick={() => setTab(name)} className={`flex-1 rounded-xl px-3 py-2 font-bold ${tab === name ? 'bg-brand-blue text-white' : 'text-slate-600 hover:bg-slate-100'}`}>{name}</button>)}
      </div>
      <div className="bg-white rounded-2xl p-4 sm:p-6 shadow-sm border">
        {tab === 'Channels' && <ChannelsTab communityId={id} />}
        {tab === 'Members' && <MembersTab communityId={id} />}
        {tab === 'Messages' && <MessagesTab communityId={id} />}
        {tab === 'Reports' && <ReportsTab communityId={id} />}
        {tab === 'Live sessions' && <LiveTab community={community} />}
      </div>
      <Toaster richColors position="top-center" />
    </div>
  );
}

function ChannelsTab({ communityId }) {
  const [channels, setChannels] = useState(null);
  const [createOpen, setCreateOpen] = useState(false);
  const load = useCallback(async () => {
    try { const data = await api.get(`/api/community/communities/${communityId}/channels`); setChannels(data.channels || []); }
    catch (error) { toast.error(describeError(error)); setChannels([]); }
  }, [communityId]);
  useEffect(() => { load(); }, [load]);
  if (channels === null) return <Spinner />;
  const patch = async (channel, body) => { try { await api.patch(`/api/admin/community/channels/${channel.id}`, body); toast.success('Channel updated'); load(); } catch (error) { toast.error(describeError(error)); } };
  return (
    <div className="space-y-3">
      <div className="flex justify-end"><button type="button" onClick={() => setCreateOpen(true)} className="rounded-full bg-brand-blue px-4 py-2 text-sm font-bold text-white">+ Add channel</button></div>
      <ul className="divide-y divide-slate-100">
        {channels.map((channel) => (
          <li key={channel.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="text-sm"><p className="font-semibold text-slate-800">{channel.kind === 'announcements' ? '📢' : channel.kind === 'live' ? '🔴' : '#'} {channel.name} <span className="text-xs text-slate-400">/{channel.slug}</span></p><p className="text-xs text-slate-500">{channel.description}</p></div>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <label className="flex items-center gap-1 text-slate-600">Slow mode <input type="number" min={0} max={3600} defaultValue={channel.slow_mode_seconds} onBlur={(event) => patch(channel, { slowModeSeconds: Number(event.target.value) })} className="w-20 rounded-lg border border-slate-300 px-2 py-1" /> s</label>
              <button type="button" onClick={() => patch(channel, { isLocked: !channel.is_locked })} className={`rounded-full px-3 py-1.5 font-bold ${channel.is_locked ? 'bg-amber-100 text-amber-800' : 'bg-slate-100 text-slate-700'}`}>{channel.is_locked ? '🔒 Unlock' : 'Lock'}</button>
              <button type="button" onClick={() => { if (window.confirm('Archive this channel? Messages are kept but it disappears for students.')) patch(channel, { isArchived: true }); }} className="rounded-full bg-slate-100 px-3 py-1.5 font-semibold text-slate-600">Archive</button>
            </div>
          </li>
        ))}
      </ul>
      {createOpen && <CreateChannelModal communityId={communityId} onClose={() => setCreateOpen(false)} onCreated={() => { setCreateOpen(false); load(); }} />}
    </div>
  );
}

function CreateChannelModal({ communityId, onClose, onCreated }) {
  const [form, setForm] = useState({ name: '', slug: '', description: '', kind: 'text' });
  const [busy, setBusy] = useState(false);
  const submit = async (event) => { event.preventDefault(); setBusy(true); try { await api.post(`/api/admin/community/communities/${communityId}/channels`, form); toast.success('Channel added'); onCreated(); } catch (error) { toast.error(describeError(error)); } finally { setBusy(false); } };
  return (
    <Modal open onClose={onClose} title="Add channel" footer={<div className="flex justify-end gap-2"><button type="button" onClick={onClose} className="rounded-full bg-slate-100 px-4 py-2 text-sm font-semibold">Cancel</button><button type="button" disabled={busy} onClick={submit} className="rounded-full bg-brand-blue px-4 py-2 text-sm font-bold text-white disabled:opacity-50">Add</button></div>}>
      <div className="space-y-3 text-sm">
        <label className="block"><span className="font-semibold text-slate-700">Name</span><input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2" /></label>
        <label className="block"><span className="font-semibold text-slate-700">Type</span><select value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2"><option value="text">Text discussion</option><option value="announcements">Announcements (tutors only)</option></select></label>
        <label className="block"><span className="font-semibold text-slate-700">Description</span><input value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2" /></label>
      </div>
    </Modal>
  );
}

function MembersTab({ communityId }) {
  const [members, setMembers] = useState(null);
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('active');
  const [offset, setOffset] = useState(0);
  const [total, setTotal] = useState(0);
  const load = useCallback(async () => {
    try { const data = await api.get(`/api/admin/community/communities/${communityId}/members?q=${encodeURIComponent(q)}&status=${status}&offset=${offset}&limit=50`); setMembers(data.members || []); setTotal(data.total || 0); }
    catch (error) { toast.error(describeError(error)); setMembers([]); }
  }, [communityId, q, status, offset]);
  useEffect(() => { const timer = setTimeout(load, 250); return () => clearTimeout(timer); }, [load]);
  const act = async (path, body, message) => { try { await api.post(`/api/community/moderate/${path}`, { communityId, ...body }); toast.success(message); load(); } catch (error) { toast.error(describeError(error)); } };
  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-2 sm:flex-row">
        <input value={q} onChange={(event) => { setQ(event.target.value); setOffset(0); }} placeholder="Search by name or email" className="flex-1 rounded-xl border border-slate-300 px-3 py-2 text-sm" />
        <select value={status} onChange={(event) => { setStatus(event.target.value); setOffset(0); }} className="rounded-xl border border-slate-300 px-3 py-2 text-sm"><option value="active">Active</option><option value="pending">Pending</option><option value="all">All</option></select>
      </div>
      {members === null ? <Spinner /> : members.length === 0 ? <EmptyState icon="👥" title="No members" /> : (
        <ul className="divide-y divide-slate-100">
          {members.map((member) => (
            <li key={member.user_id} className="flex flex-col gap-2 py-2 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex min-w-0 items-center gap-3"><Avatar name={member.profile?.full_name} src={member.profile?.avatar_url} size={32} /><div className="min-w-0"><p className="truncate text-sm font-semibold text-slate-800">{member.profile?.full_name || 'Student'} {member.role === 'moderator' && <span className="ml-1 rounded-full bg-purple-100 px-1.5 text-[10px] font-bold uppercase text-purple-700">Moderator</span>}</p><p className="truncate text-xs text-slate-500">{member.profile?.email} · joined {new Date(member.joined_at).toLocaleDateString('en-NG')}</p></div></div>
              <div className="flex flex-wrap gap-1.5 text-[11px]">
                {member.status === 'pending' ? <button type="button" onClick={() => act('member/approve', { userId: member.user_id, approve: true }, 'Approved')} className="rounded-full bg-brand-blue px-2.5 py-1 font-bold text-white">Approve</button> : (
                  <>
                    <button type="button" onClick={() => act('member/role', { userId: member.user_id, role: member.role === 'moderator' ? 'member' : 'moderator' }, 'Role updated')} className="rounded-full bg-purple-50 px-2.5 py-1 font-bold text-purple-700">{member.role === 'moderator' ? 'Demote' : 'Make moderator'}</button>
                    <button type="button" onClick={() => act('member/mute', { userId: member.user_id, minutes: 60 }, 'Muted for 1 hour')} className="rounded-full bg-slate-100 px-2.5 py-1 font-bold text-slate-700">Mute 1h</button>
                    <button type="button" onClick={() => act('member/ban', { userId: member.user_id, days: 7 }, 'Banned for 7 days')} className="rounded-full bg-red-50 px-2.5 py-1 font-bold text-red-700">Ban 7d</button>
                  </>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      <div className="flex items-center justify-between text-xs text-slate-500"><span>{total} total</span><span className="flex gap-2"><button type="button" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - 50))} className="rounded-full bg-slate-100 px-3 py-1 font-semibold disabled:opacity-40">Previous</button><button type="button" disabled={offset + 50 >= total} onClick={() => setOffset(offset + 50)} className="rounded-full bg-slate-100 px-3 py-1 font-semibold disabled:opacity-40">Next</button></span></div>
    </div>
  );
}

function MessagesTab({ communityId }) {
  const [messages, setMessages] = useState(null);
  const [offset, setOffset] = useState(0);
  const load = useCallback(async () => {
    try { const data = await api.get(`/api/admin/community/communities/${communityId}/messages?offset=${offset}&limit=50`); setMessages(data.messages || []); }
    catch (error) { toast.error(describeError(error)); setMessages([]); }
  }, [communityId, offset]);
  useEffect(() => { load(); }, [load]);
  if (messages === null) return <Spinner />;
  if (!messages.length) return <EmptyState icon="💬" title="No messages" />;
  const remove = async (message) => { try { await api.delete(`/api/community/messages/${message.id}`, { reason: 'Removed by administrator' }); toast.success('Message removed'); load(); } catch (error) { toast.error(describeError(error)); } };
  const purge = async (message) => { if (!window.confirm('Permanently delete this message and its files? This cannot be undone.')) return; try { await api.post('/api/community/moderate/message/purge', { messageId: message.id, reason: 'Illegal content' }); toast.success('Message purged'); load(); } catch (error) { toast.error(describeError(error)); } };
  return (
    <div className="space-y-3">
      <ul className="divide-y divide-slate-100">
        {messages.map((message) => (
          <li key={message.id} className="py-2 text-sm">
            <p className="text-xs text-slate-500">#{message.channel?.name || '—'} · <b className="text-slate-700">{message.author_name}</b> · {new Date(message.created_at).toLocaleString('en-NG')} {message.deleted_at && <span className="rounded bg-slate-100 px-1 font-semibold text-slate-500">removed</span>}</p>
            <p className="whitespace-pre-wrap text-slate-800">{message.content || (message.attachments?.length ? '(attachment)' : '—')}</p>
            {!message.deleted_at && <div className="mt-1 flex gap-2 text-xs"><button type="button" onClick={() => remove(message)} className="rounded-full bg-slate-100 px-3 py-1 font-semibold text-slate-700">Remove</button><button type="button" onClick={() => purge(message)} className="rounded-full bg-red-50 px-3 py-1 font-bold text-red-700">Purge permanently</button></div>}
          </li>
        ))}
      </ul>
      <div className="flex justify-end gap-2 text-xs"><button type="button" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - 50))} className="rounded-full bg-slate-100 px-3 py-1 font-semibold disabled:opacity-40">Newer</button><button type="button" disabled={messages.length < 50} onClick={() => setOffset(offset + 50)} className="rounded-full bg-slate-100 px-3 py-1 font-semibold disabled:opacity-40">Older</button></div>
    </div>
  );
}

function ReportsTab({ communityId }) {
  const [reports, setReports] = useState(null);
  const load = useCallback(async () => {
    try { const data = await api.get(`/api/community/moderate/reports?communityId=${communityId}`); setReports(data.reports || []); }
    catch (error) { toast.error(describeError(error)); setReports([]); }
  }, [communityId]);
  useEffect(() => { load(); }, [load]);
  if (reports === null) return <Spinner />;
  if (!reports.length) return <EmptyState icon="✅" title="No open reports" />;
  const decide = async (report, resolve) => { try { await api.post(`/api/admin/community/reports/${report.id}`, { resolve }); toast.success(resolve ? 'Resolved' : 'Dismissed'); load(); } catch (error) { toast.error(describeError(error)); } };
  return (
    <ul className="divide-y divide-slate-100">
      {reports.map((report) => (
        <li key={report.id} className="py-3 text-sm">
          <p className="text-xs font-bold capitalize text-red-600">{report.reason.replace('_', ' ')} <span className="font-normal text-slate-400">· {new Date(report.created_at).toLocaleString('en-NG')}</span></p>
          {report.message && <p className="mt-1 rounded-lg bg-slate-50 px-2 py-1.5 text-slate-700"><b>{report.message.author_name}:</b> {report.message.content || '(attachment)'}</p>}
          <div className="mt-2 flex gap-2 text-xs"><button type="button" onClick={() => decide(report, true)} className="rounded-full bg-brand-blue px-3 py-1.5 font-bold text-white">Resolve</button><button type="button" onClick={() => decide(report, false)} className="rounded-full bg-slate-100 px-3 py-1.5 font-semibold text-slate-700">Dismiss</button></div>
        </li>
      ))}
    </ul>
  );
}

function LiveTab({ community }) {
  return <LiveManager communities={[community]} defaultCommunityId={community.id} />;
}
