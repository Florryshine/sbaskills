'use client';
import { MentionGroupsPanel } from './MentionGroupsPanel';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { api, describeError } from '@/lib/community/client';
import { useCommunity } from './CommunityProvider';
import { Avatar, Modal, Spinner, UnreadBadge, EmptyState } from './ui';

const KIND_ICON = { text: '#', announcements: '📢', live: '🔴' };

/** Sidebar: community rail + channel list + utility panels. Mobile: a drawer. */
export function CommunitySidebar({ community, channels, open, onClose, onNavigate }) {
  const { communities, unreadByChannel, unreadByCommunity, isMemberOf, isModeratorOf } = useCommunity();
  const pathname = usePathname();
  const [panel, setPanel] = useState(null); // 'members' | 'live' | 'settings' | 'moderation'
  useEffect(() => { if (!open) setPanel(null); }, [open, pathname]);

  const handle = (path) => { onNavigate?.(); return path; };

  // While the mobile drawer is open, stop the page behind it from scrolling
  // and keep the header clear of the iOS status bar (viewport-fit=cover).
  useEffect(() => {
    if (typeof document === 'undefined') return;
    document.body.style.overflow = open ? 'hidden' : '';
    return () => { document.body.style.overflow = ''; };
  }, [open]);

  return (
    <>
      {open && <button type="button" aria-label="Close menu" className="fixed inset-0 z-30 bg-slate-900/50 lg:hidden" onClick={onClose} />}
      <aside className={`fixed inset-y-0 left-0 z-40 flex w-[86vw] max-w-xs flex-col bg-white pt-[env(safe-area-inset-top)] shadow-2xl transition-transform duration-200 lg:static lg:z-auto lg:w-[300px] lg:shrink-0 lg:translate-x-0 lg:pt-0 lg:shadow-none lg:border-r lg:border-slate-200 ${open ? 'translate-x-0' : '-translate-x-full'}`} aria-label="Community navigation">
        <div className="flex items-center gap-3 border-b border-slate-100 px-4 py-3">
          <span className="text-2xl" aria-hidden="true">{community.emoji}</span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-base font-extrabold text-brand-dark">{community.name}</p>
            <p className="truncate text-xs text-slate-500">{community.description || community.kind}</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close menu" className="min-h-[44px] min-w-[44px] rounded-full p-2 text-slate-500 hover:bg-slate-100 lg:hidden">✕</button>
        </div>

        <nav className="flex-1 overflow-y-auto px-2 py-2" aria-label="Channels">
          <p className="px-2 pb-1 pt-2 text-[11px] font-bold uppercase tracking-[0.18em] text-slate-400">Channels</p>
          <ul className="space-y-0.5">
            {channels.map((channel) => {
              const unread = unreadByChannel.get(channel.id)?.unread_count || 0;
              const active = pathname.includes(`/c/${channel.slug}`);
              return (
                <li key={channel.id}>
                  <Link href={handle(`/community/${community.slug}/c/${channel.slug}`)} aria-current={active ? 'page' : undefined}
                    className={`flex items-center gap-2 rounded-xl px-2.5 py-2.5 text-sm ${active ? 'bg-brand-blue text-white' : 'text-slate-700 hover:bg-slate-100'}`}>
                    <span aria-hidden="true" className={`w-5 text-center ${channel.kind === 'live' ? 'text-xs' : ''}`}>{KIND_ICON[channel.kind] || '#'}</span>
                    <span className="min-w-0 flex-1 truncate font-semibold">{channel.name}</span>
                    {channel.is_locked && <span aria-label="Read-only" title="Read-only">🔒</span>}
                    {unread > 0 && !(active && unread === 0) && <UnreadBadge count={unread} />}
                  </Link>
                </li>
              );
            })}
          </ul>

          <p className="px-2 pb-1 pt-4 text-[11px] font-bold uppercase tracking-[0.18em] text-slate-400">Community</p>
          <ul className="space-y-0.5 text-sm">
            <li><SidebarButton onClick={() => setPanel('live')} icon="🔴" label="Live sessions" /></li>
            <li><SidebarButton onClick={() => setPanel('members')} icon="👥" label="Members" /></li>
            {isMemberOf(community.id) && <li><SidebarButton onClick={() => setPanel('groups')} icon="👥" label="Groups" /></li>}
            {isModeratorOf(community.id) && <li><SidebarButton onClick={() => setPanel('moderation')} icon="🛡️" label="Moderation" /></li>}
            {isMemberOf(community.id) && <li><SidebarButton onClick={() => setPanel('settings')} icon="🔔" label="Notification settings" /></li>}
            <li><Link href="/community" className="flex items-center gap-2 rounded-xl px-2.5 py-2.5 text-slate-700 hover:bg-slate-100"><span aria-hidden="true">←</span> All communities</Link></li>
          </ul>

          <p className="px-2 pb-1 pt-4 text-[11px] font-bold uppercase tracking-[0.18em] text-slate-400">Your communities</p>
          <ul className="space-y-0.5">
            {communities.filter((c) => c.membership?.status === 'active').map((c) => (
              <li key={c.id}>
                <Link href={`/community/${c.slug}`} className={`flex items-center gap-2 rounded-xl px-2.5 py-2 text-sm ${c.id === community.id ? 'bg-slate-100 text-slate-900' : 'text-slate-700 hover:bg-slate-100'}`}>
                  <span aria-hidden="true">{c.emoji}</span><span className="min-w-0 flex-1 truncate font-semibold">{c.name}</span>
                  <UnreadBadge count={unreadByCommunity.get(c.id)} />
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </aside>

      {panel && <SidebarPanel kind={panel} community={community} onClose={() => setPanel(null)} />}
    </>
  );
}

function SidebarButton({ onClick, icon, label }) {
  return <button type="button" onClick={onClick} className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2.5 text-left text-slate-700 hover:bg-slate-100"><span aria-hidden="true">{icon}</span><span className="font-semibold">{label}</span></button>;
}

function SidebarPanel({ kind, community, onClose }) {
  const { isStaff, isModeratorOf } = useCommunity();
  const titles = { members: 'Members', live: 'Live sessions', settings: 'Notification settings', moderation: 'Moderation', groups: 'Groups' };
  return (
    <Modal open onClose={onClose} title={titles[kind]}>
      {kind === 'members' && <MembersPanel community={community} />}
      {kind === 'groups' && <MentionGroupsPanel community={community} />}
      {kind === 'live' && <LiveSessionsPanel community={community} />}
      {kind === 'settings' && <SettingsPanel community={community} />}
      {kind === 'moderation' && (isModeratorOf(community.id) ? <ModerationPanel community={community} isStaff={isStaff} /> : <p className="text-sm text-slate-500">Moderators only.</p>)}
    </Modal>
  );
}

export function MembersPanel({ community }) {
  const [query, setQuery] = useState('');
  const [members, setMembers] = useState([]);
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    const timer = setTimeout(async () => {
      setLoading(true);
      try { const data = await api.get(`/api/community/members?communityId=${community.id}&q=${encodeURIComponent(query)}`); setMembers(data.members || []); }
      catch (error) { toast.error(describeError(error)); }
      finally { setLoading(false); }
    }, 250);
    return () => clearTimeout(timer);
  }, [query, community.id]);
  return (
    <div>
      <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search members by name" aria-label="Search members" className="mb-3 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-brand-blue focus:outline-none" />
      {loading && <Spinner />}
      {!loading && members.length === 0 && <p className="py-4 text-center text-xs text-slate-500">No members found.</p>}
      <ul className="space-y-1">
        {members.map((member) => (
          <li key={member.user_id} className="flex items-center gap-3 rounded-xl px-2 py-2 hover:bg-slate-50">
            <Avatar name={member.full_name} src={member.avatar_url} size={32} />
            <span className="min-w-0 flex-1 truncate text-sm font-semibold text-slate-800">{member.full_name}</span>
            {member.member_role === 'moderator' && <span className="text-[10px] font-bold uppercase text-purple-600">Moderator</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function LiveSessionsPanel({ community }) {
  const router = useRouter();
  const [sessions, setSessions] = useState(null);
  useEffect(() => {
    api.get(`/api/community/live?communityId=${community.id}`).then((data) => setSessions(data.sessions || [])).catch((error) => toast.error(describeError(error)));
  }, [community.id]);
  if (!sessions) return <Spinner />;
  if (!sessions.length) return <EmptyState icon="🔴" title="No live sessions yet" hint="Tutors schedule live audio lessons here. You will join as a listener." />;
  return (
    <ul className="space-y-2">
      {sessions.map((session) => (
        <li key={session.id} className="flex items-center gap-3 rounded-xl border border-slate-200 px-3 py-2">
          <span className={`h-2.5 w-2.5 rounded-full ${session.status === 'live' ? 'animate-pulse bg-red-600' : session.status === 'ended' ? 'bg-slate-300' : 'bg-blue-400'}`} aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold text-slate-800">{session.title}</p>
            <p className="text-xs text-slate-500">{session.host_name} · {new Date(session.starts_at).toLocaleString('en-NG', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</p>
          </div>
          {session.status === 'live' && <button type="button" onClick={() => router.push(`/community/live/${session.id}`)} className="rounded-full bg-red-600 px-3 py-1.5 text-xs font-bold text-white">Join</button>}
          {session.status === 'ended' && session.recording_url && <a href={session.recording_url} target="_blank" rel="noopener noreferrer" className="rounded-full bg-slate-100 px-3 py-1.5 text-xs font-bold text-slate-700">▶ Recording</a>}
        </li>
      ))}
    </ul>
  );
}

export function SettingsPanel({ community }) {
  const { reload } = useCommunity();
  const [level, setLevel] = useState(community.membership?.notify_level || 'mentions');
  const [live, setLive] = useState(Boolean(community.membership?.notify_live));
  const [saving, setSaving] = useState(false);
  const save = async (patch) => {
    setSaving(true);
    try { await api.patch(`/api/community/communities/${community.id}/preferences`, patch); await reload(); toast.success('Preferences saved'); }
    catch (error) { toast.error(describeError(error)); }
    finally { setSaving(false); }
  };
  return (
    <div className="space-y-3 text-sm">
      <fieldset className="space-y-2">
        <legend className="font-semibold text-slate-800">Notify me about</legend>
        {[
          ['mentions', 'Replies, mentions and threads I follow (recommended)'],
          ['all', 'All announcements (not available for very large communities)'],
          ['none', 'Nothing'],
        ].map(([value, label]) => (
          <label key={value} className="flex cursor-pointer items-start gap-2 text-slate-600">
            <input type="radio" name="notify_level" value={value} checked={level === value} disabled={saving} onChange={() => { setLevel(value); save({ notify_level: value }); }} className="mt-0.5 accent-brand-blue" />
            {label}
          </label>
        ))}
      </fieldset>
      <label className="flex cursor-pointer items-center gap-2 text-slate-600">
        <input type="checkbox" checked={live} disabled={saving} onChange={(event) => { setLive(event.target.checked); save({ notify_live: event.target.checked }); }} className="accent-brand-blue" />
        Remind me when a live session is about to start
      </label>
      <p className="text-xs text-slate-400">You always see unread badges for new messages and announcements — these settings only control extra alerts.</p>
    </div>
  );
}

export function ModerationPanel({ community, isStaff }) {
  const [tab, setTab] = useState('reports');
  return (
    <div>
      <div className="mb-3 flex gap-1 rounded-xl bg-slate-100 p-1 text-xs font-semibold">
        {['reports', 'pending', 'members'].map((value) => (
          <button key={value} type="button" onClick={() => setTab(value)} className={`flex-1 rounded-lg px-2 py-1.5 capitalize ${tab === value ? 'bg-white text-brand-blue shadow-sm' : 'text-slate-600'}`}>{value === 'pending' ? 'Join requests' : value}</button>
        ))}
      </div>
      {tab === 'reports' && <ReportsList community={community} />}
      {tab === 'pending' && <PendingList community={community} />}
      {tab === 'members' && <MemberActions community={community} isStaff={isStaff} />}
    </div>
  );
}

export function ReportsList({ community, onChanged }) {
  const [reports, setReports] = useState(null);
  const load = useCallback(async () => {
    try { const data = await api.get(`/api/community/moderate/reports?communityId=${community.id}`); setReports(data.reports || []); }
    catch (error) { toast.error(describeError(error)); }
  }, [community.id]);
  useEffect(() => { load(); }, [load]);
  if (!reports) return <Spinner />;
  if (!reports.length) return <EmptyState icon="✅" title="No open reports" hint="When students report a message it will appear here." />;
  const decide = async (id, resolve) => {
    try { await api.post('/api/community/moderate/report/decide', { reportId: id, resolve }); toast.success(resolve ? 'Report resolved' : 'Report dismissed'); load(); onChanged?.(); }
    catch (error) { toast.error(describeError(error)); }
  };
  return (
    <ul className="space-y-2">
      {reports.map((report) => (
        <li key={report.id} className="rounded-xl border border-slate-200 p-3">
          <p className="text-xs font-bold capitalize text-red-600">{report.reason.replace('_', ' ')} <span className="font-normal text-slate-400">· {new Date(report.created_at).toLocaleString('en-NG')}</span></p>
          {report.message && <p className="mt-1 rounded-lg bg-slate-50 px-2 py-1.5 text-sm text-slate-700"><b>{report.message.author_name}:</b> {report.message.content || '(attachment)'}</p>}
          {report.details && <p className="mt-1 text-xs text-slate-500">“{report.details}”</p>}
          <div className="mt-2 flex gap-2 text-xs">
            <button type="button" onClick={() => decide(report.id, true)} className="rounded-full bg-brand-blue px-3 py-1.5 font-bold text-white">Mark resolved</button>
            <button type="button" onClick={() => decide(report.id, false)} className="rounded-full bg-slate-100 px-3 py-1.5 font-semibold text-slate-700">Dismiss</button>
            {report.message && (
              <button type="button" onClick={async () => { try { await api.delete(`/api/community/messages/${report.message.id}`, { reason: `Report: ${report.reason}` }); toast.success('Message removed'); load(); } catch (error) { toast.error(describeError(error)); } }} className="rounded-full bg-red-50 px-3 py-1.5 font-semibold text-red-700">Remove message</button>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}

export function PendingList({ community }) {
  const [pending, setPending] = useState(null);
  const load = useCallback(async () => {
    try { const data = await api.get(`/api/community/moderate/pending?communityId=${community.id}`); setPending(data.pending || []); }
    catch (error) { toast.error(describeError(error)); }
  }, [community.id]);
  useEffect(() => { load(); }, [load]);
  if (!pending) return <Spinner />;
  if (!pending.length) return <EmptyState icon="📭" title="No pending requests" />;
  const decide = async (userId, approve) => {
    try { await api.post('/api/community/moderate/member/approve', { communityId: community.id, userId, approve }); toast.success(approve ? 'Member approved' : 'Request declined'); load(); }
    catch (error) { toast.error(describeError(error)); }
  };
  return (
    <ul className="space-y-2">
      {pending.map((row) => (
        <li key={row.user_id} className="flex items-center gap-3 rounded-xl border border-slate-200 px-3 py-2">
          <Avatar name={row.full_name} size={32} />
          <span className="min-w-0 flex-1 truncate text-sm font-semibold text-slate-800">{row.full_name}</span>
          <button type="button" onClick={() => decide(row.user_id, true)} className="rounded-full bg-brand-blue px-3 py-1.5 text-xs font-bold text-white">Approve</button>
          <button type="button" onClick={() => decide(row.user_id, false)} className="rounded-full bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-700">Decline</button>
        </li>
      ))}
    </ul>
  );
}

export function MemberActions({ community, isStaff }) {
  const [query, setQuery] = useState('');
  const [members, setMembers] = useState([]);
  const [target, setTarget] = useState(null);
  const [action, setAction] = useState(null);
  const [reason, setReason] = useState('');
  const [days, setDays] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const timer = setTimeout(async () => {
      try { const data = await api.get(`/api/community/members?communityId=${community.id}&q=${encodeURIComponent(query)}`); setMembers(data.members || []); } catch { setMembers([]); }
    }, 250);
    return () => clearTimeout(timer);
  }, [query, community.id]);
  const apply = async () => {
    setBusy(true);
    try {
      const base = { communityId: community.id, userId: target.user_id, reason };
      if (action === 'mute') await api.post('/api/community/moderate/member/mute', { ...base, minutes: Number(days) * 1440 || 60 });
      if (action === 'ban') await api.post('/api/community/moderate/member/ban', { ...base, days: days ? Number(days) : null });
      if (action === 'role') await api.post('/api/community/moderate/member/role', { communityId: community.id, userId: target.user_id, role: target.member_role === 'moderator' ? 'member' : 'moderator' });
      toast.success('Done');
      setAction(null); setTarget(null); setReason(''); setDays('');
    } catch (error) { toast.error(describeError(error)); }
    finally { setBusy(false); }
  };
  return (
    <div>
      <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Find a member" aria-label="Find a member" className="mb-3 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
      <ul className="space-y-1">
        {members.map((member) => (
          <li key={member.user_id} className="flex items-center gap-3 rounded-xl px-2 py-1.5">
            <Avatar name={member.full_name} src={member.avatar_url} size={30} />
            <span className="min-w-0 flex-1 truncate text-sm font-semibold text-slate-800">{member.full_name}</span>
            <button type="button" onClick={() => { setTarget(member); setAction('mute'); }} className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-bold text-slate-700">Mute</button>
            <button type="button" onClick={() => { setTarget(member); setAction('ban'); }} className="rounded-full bg-red-50 px-2.5 py-1 text-[11px] font-bold text-red-700">Ban</button>
            {isStaff && <button type="button" onClick={() => { setTarget(member); setAction('role'); }} className="rounded-full bg-purple-50 px-2.5 py-1 text-[11px] font-bold text-purple-700">{member.member_role === 'moderator' ? 'Demote' : 'Promote'}</button>}
          </li>
        ))}
      </ul>
      {action && (
        <Modal open onClose={() => setAction(null)} title={`${action === 'role' ? (target.member_role === 'moderator' ? 'Demote' : 'Promote') : action === 'mute' ? 'Mute' : 'Ban'} ${target.full_name}?`} footer={<div className="flex justify-end gap-2"><button type="button" onClick={() => setAction(null)} className="rounded-full bg-slate-100 px-4 py-2 text-sm font-semibold">Cancel</button><button type="button" disabled={busy} onClick={apply} className="rounded-full bg-brand-blue px-4 py-2 text-sm font-bold text-white disabled:opacity-50">Confirm</button></div>}>
          <div className="space-y-2 text-sm">
            {action !== 'role' && <input value={reason} onChange={(event) => setReason(event.target.value)} placeholder="Reason (optional)" className="w-full rounded-xl border border-slate-300 px-3 py-2" />}
            {action === 'mute' && <input type="number" min={1} value={days} onChange={(event) => setDays(event.target.value)} placeholder="Days (default 1)" className="w-full rounded-xl border border-slate-300 px-3 py-2" />}
            {action === 'ban' && <input type="number" min={1} value={days} onChange={(event) => setDays(event.target.value)} placeholder="Days (leave empty for permanent)" className="w-full rounded-xl border border-slate-300 px-3 py-2" />}
            <p className="text-xs text-slate-500">Every moderation action is recorded in the audit trail.</p>
          </div>
        </Modal>
      )}
    </div>
  );
}
