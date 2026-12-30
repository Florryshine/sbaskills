'use client';

import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { api, describeError } from '@/lib/community/client';
import { Avatar } from './ui';
import { useCommunity } from './CommunityProvider';

// Mention groups ("classes") of a community. Members join open groups and
// leave whenever they like; tutors/admins create, rename and delete groups,
// approve requests and add or remove members.
export function MentionGroupsPanel({ community }) {
  const { isStaff } = useCommunity();
  const [groups, setGroups] = useState(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [approval, setApproval] = useState(false);
  const [busy, setBusy] = useState(false);
  const [managing, setManaging] = useState(null); // group being managed by staff

  const load = useCallback(async () => {
    try {
      const data = await api.get(`/api/community/communities/${community.id}/groups`);
      setGroups(data.groups || []);
    } catch (error) {
      setGroups([]);
    }
  }, [community.id]);
  useEffect(() => { load(); }, [load]);

  const run = async (fn, success) => {
    setBusy(true);
    try {
      await fn();
      await load();
      if (success) toast.success(success);
    } catch (error) {
      toast.error(describeError(error));
    } finally {
      setBusy(false);
    }
  };

  const create = () => run(async () => {
    await api.post(`/api/community/communities/${community.id}/groups`, { name, description, joinPolicy: approval ? 'approval' : 'open' });
    setName(''); setDescription(''); setApproval(false);
  }, 'Group created.');

  const join = (group) => run(() => api.post(`/api/community/groups/${group.id}/join`), group.join_policy === 'approval' && !isStaff ? 'Request sent. A tutor will approve it.' : 'You joined this group.');
  const leave = (group) => run(() => api.post(`/api/community/groups/${group.id}/leave`), 'You left this group.');

  return (
    <div className="space-y-3 text-sm">
      <p className="text-xs text-slate-500">Groups let tutors mention a whole class with <b>@Group name</b>. Join the groups that apply to you so you do not miss those mentions.</p>
      {groups === null ? <p className="text-slate-400">Loading…</p> : groups.length === 0 ? <p className="text-slate-500">No groups yet{isStaff ? '. Create the first one below.' : '.'}</p> : (
        <ul className="space-y-2">
          {groups.map((group) => (
            <li key={group.id} className="rounded-xl border border-slate-200 bg-slate-50 p-2.5">
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold text-slate-800">{group.name}</p>
                  <p className="text-xs text-slate-500">{group.member_count} {group.member_count === 1 ? 'member' : 'members'} · {group.join_policy === 'open' ? 'open to join' : 'join by approval'}{group.description ? ` · ${group.description}` : ''}</p>
                </div>
                {group.joined_by_me ? (
                  <button type="button" disabled={busy} onClick={() => leave(group)} className="rounded-full bg-slate-200 px-3 py-1 text-xs font-semibold text-slate-700 disabled:opacity-50">Leave</button>
                ) : group.my_status === 'pending' ? (
                  <span className="rounded-full bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-700">Requested</span>
                ) : (
                  <button type="button" disabled={busy} onClick={() => join(group)} className="rounded-full bg-brand-blue px-3 py-1 text-xs font-bold text-white disabled:opacity-50">{group.join_policy === 'approval' ? 'Request' : 'Join'}</button>
                )}
              </div>
              {isStaff && (
                <button type="button" onClick={() => setManaging(managing === group.id ? null : group.id)} aria-expanded={managing === group.id} className="mt-1.5 text-xs font-semibold text-brand-blue">Manage</button>
              )}
            </li>
          ))}
        </ul>
      )}
      {managing && groups?.find((g) => g.id === managing) && (
        <GroupManager communityId={community.id} group={groups.find((g) => g.id === managing)} onChanged={load} onClose={() => setManaging(null)} />
      )}
      {isStaff && (
        <form onSubmit={(event) => { event.preventDefault(); create(); }} className="space-y-2 border-t border-slate-100 pt-3">
          <p className="font-semibold text-slate-800">Create a group</p>
          <input value={name} onChange={(event) => setName(event.target.value)} maxLength={40} placeholder="e.g. SS2 Science" aria-label="Group name" className="w-full rounded-xl border border-slate-300 px-3 py-2" />
          <input value={description} onChange={(event) => setDescription(event.target.value)} maxLength={200} placeholder="Description (optional)" aria-label="Group description" className="w-full rounded-xl border border-slate-300 px-3 py-2" />
          <label className="flex items-center gap-2 text-xs text-slate-600">
            <input type="checkbox" checked={approval} onChange={(event) => setApproval(event.target.checked)} className="accent-brand-blue" /> Students need approval to join
          </label>
          <button type="submit" disabled={busy || name.trim().length < 2} className="rounded-full bg-brand-blue px-4 py-1.5 text-xs font-bold text-white disabled:opacity-50">Create group</button>
        </form>
      )}
    </div>
  );
}

function GroupManager({ communityId, group, onChanged, onClose }) {
  const [members, setMembers] = useState([]);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const data = await api.get(`/api/community/groups/${group.id}/members`);
      setMembers(data.members || []);
    } catch { setMembers([]); }
  }, [group.id]);
  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    if (query.trim().length < 2) { setResults([]); return undefined; }
    const timer = setTimeout(() => {
      api.get(`/api/community/members?communityId=${communityId}&q=${encodeURIComponent(query)}&limit=5`)
        .then((data) => setResults((data.members || []).filter((m) => !members.some((x) => x.user_id === m.user_id))))
        .catch(() => setResults([]));
    }, 250);
    return () => clearTimeout(timer);
  }, [query, members, communityId]);

  const act = async (userId, active) => {
    setBusy(true);
    try {
      await api.post(`/api/community/groups/${group.id}/members`, { userId, active });
      await load();
      await onChanged?.();
    } catch (error) {
      toast.error(describeError(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-2.5">
      <div className="flex items-center justify-between">
        <p className="font-semibold text-slate-800">Manage {group.name}</p>
        <button type="button" onClick={onClose} aria-label="Close manager" className="rounded-full p-1 text-slate-500 hover:bg-slate-100">✕</button>
      </div>
      <ul className="mt-2 space-y-1">
        {members.map((member) => (
          <li key={member.user_id} className="flex items-center gap-2 text-xs">
            <Avatar name={member.user_name} size={22} />
            <span className="min-w-0 flex-1 truncate text-slate-700">{member.user_name}</span>
            {member.status === 'pending' && <span className="text-amber-600">Pending</span>}
            <button type="button" disabled={busy} onClick={() => act(member.user_id, true)} className="rounded-full bg-blue-50 px-2 py-0.5 font-semibold text-brand-blue disabled:opacity-50">{member.status === 'pending' ? 'Approve' : 'Active'}</button>
            <button type="button" disabled={busy} onClick={() => act(member.user_id, false)} className="rounded-full bg-red-50 px-2 py-0.5 font-semibold text-red-600 disabled:opacity-50">Remove</button>
          </li>
        ))}
      </ul>
      <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search members to add…" aria-label="Search members to add" className="mt-2 w-full rounded-xl border border-slate-300 px-3 py-1.5 text-xs" />
      {results.length > 0 && (
        <ul className="mt-1 max-h-32 overflow-y-auto rounded-xl border border-slate-200">
          {results.map((member) => (
            <li key={member.user_id}>
              <button type="button" disabled={busy} onClick={() => act(member.user_id, true)} className="flex w-full items-center gap-2 px-2 py-1.5 text-left text-xs hover:bg-slate-50">
                <Avatar name={member.full_name} size={20} /> <span className="truncate">{member.full_name}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
