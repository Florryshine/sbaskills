'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { api, useChannelMessages, describeError } from '@/lib/community/client';
import { REALTIME_EVENTS } from '@/lib/community/shared';
import { PollDialog } from './PollDialog';
import { MessageItem } from './MessageItem';
import { ImageLightbox } from './Attachments';
import { Composer } from './Composer';
import { ThreadView } from './ThreadView';
import { groupByDay, Spinner, EmptyState, UnreadBadge } from './ui';

export function ChannelView({ community, channel, isStaff, isModerator, isMember, membership, currentUserId, initialThreadId, initialMessageId, onOpenThread: navigateThread, searchOpen: externalSearchOpen, onCloseSearch }) {
  const router = useRouter();
  const canRead = isStaff || isMember;
  const { messages, pinned, loading, loadingOlder, hasMore, error, status, loadOlder, send, broadcast, markRead, recordViews, upsert, remove, setPinned, catchUp } = useChannelMessages({ channelId: channel.id, communityId: community.id, enabled: canRead });\n  const latestMessageIds = new Set(messages.slice().sort((a, b) => Number(a.id) - Number(b.id)).slice(-2).map((message) => message.id));
  const [replyTo, setReplyTo] = useState(null);
  const [threadId, setThreadId] = useState(initialThreadId ? Number(initialThreadId) : null);
  const [lightbox, setLightbox] = useState(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState(null);
  const [channelSlugs, setChannelSlugs] = useState(null);
  const listRef = useRef(null);
  const bottomRef = useRef(null);
  const stickToBottom = useRef(true);
  const [showJump, setShowJump] = useState(false);
  const [newBelow, setNewBelow] = useState(0);
  const lastCount = useRef(0);

  const [pollOpen, setPollOpen] = useState(false);
  // A vote or status change replaces the poll state on its message everywhere.
  // The broadcast carries only SHARED state: my_choices / has_voted /
  // can_manage belong to the acting user and must not leak to other clients.
  const onPollChanged = (poll) => {
    if (!poll) return;
    upsert([{ id: poll.message_id, poll }]);
    const { my_choices, has_voted, can_manage, ...shared } = poll;
    void my_choices; void has_voted; void can_manage;
    broadcast(REALTIME_EVENTS.POLL_UPDATED, { id: poll.message_id, poll: shared });
  };
  const onPollCreated = (result) => {
    if (result?.message) { upsert([result.message]); broadcast(REALTIME_EVENTS.MESSAGE_NEW, { message: result.message }); }
    else catchUp();
  };

  useEffect(() => {
    if (externalSearchOpen !== undefined) setSearchOpen(externalSearchOpen);
  }, [externalSearchOpen]);

  const closeSearch = () => { setSearchOpen(false); setSearchResults(null); setSearchQuery(''); onCloseSearch?.(); };

  // Keep the view pinned to the latest message when the user is already at the bottom.
  useEffect(() => {
    const count = messages.length;
    if (count > lastCount.current) {
      if (stickToBottom.current) requestAnimationFrame(() => bottomRef.current?.scrollIntoView({ block: 'end' }));
      else setNewBelow((n) => n + (count - lastCount.current));
    }
    lastCount.current = count;
  }, [messages]);

  useEffect(() => {
    const node = listRef.current;
    if (!node) return undefined;
    const onScroll = () => {
      const nearBottom = node.scrollHeight - node.scrollTop - node.clientHeight < 120;
      stickToBottom.current = nearBottom;
      setShowJump(!nearBottom);
      if (nearBottom) setNewBelow(0);
    };
    node.addEventListener('scroll', onScroll, { passive: true });
    return () => node.removeEventListener('scroll', onScroll);
  }, [listRef]);

  // Mark read (unread badges) and record view receipts (who saw what) when the
  // newest message is on screen and the tab is visible. recordViews de-dupes
  // per session, so this stays one small POST per new message at most.
  useEffect(() => {
    if (!messages.length || !stickToBottom.current || document.visibilityState !== 'visible') return;
    const latest = messages[messages.length - 1];
    if (latest.author_id === currentUserId) return;
    markRead(latest.id);
    recordViews(messages.filter((m) => m.author_id !== currentUserId));
  }, [messages, markRead, recordViews, currentUserId]);

  useEffect(() => {
    if (initialMessageId && messages.length) {
      const node = document.getElementById(`m-${initialMessageId}`);
      if (node) { stickToBottom.current = false; node.scrollIntoView({ block: 'center' }); node.classList.add('ring-2', 'ring-brand-yellow'); setTimeout(() => node.classList.remove('ring-2', 'ring-brand-yellow'), 2500); }
    }
  }, [initialMessageId, messages.length]);

  useEffect(() => {
    if (initialThreadId) setThreadId(Number(initialThreadId));
  }, [initialThreadId]);

  const run = useCallback(async (fn, successMessage) => {
    try { await fn(); if (successMessage) toast.success(successMessage); return true; }
    catch (error) { toast.error(describeError(error)); return false; }
  }, []);

  const onReact = useCallback((id, emoji, active) => run(async () => {
    const result = await api.post(`/api/community/messages/${id}/react`, { emoji, active });
    upsert([{ id, reactions: result.reactions, my_reactions: result.my_reactions }]);
    broadcast(REALTIME_EVENTS.MESSAGE_REACTION, { id, reactions: result.reactions, my_reactions: result.my_reactions });
  }), [run, upsert, broadcast]);

  const onEdit = useCallback((id, content) => run(async () => {
    const result = await api.patch(`/api/community/messages/${id}`, { content });
    upsert([result.message]);
    broadcast(REALTIME_EVENTS.MESSAGE_UPDATED, { message: result.message });
  }), [run, upsert, broadcast]);

  const onDelete = useCallback((id, reason) => run(async () => {
    const result = await api.delete(`/api/community/messages/${id}`, { reason });
    remove(id);
    broadcast(REALTIME_EVENTS.MESSAGE_DELETED, { id });
    setPinned((prev) => prev.filter((m) => m.id !== id));
    return result;
  }), [run, remove, broadcast, setPinned]);

  const onPin = useCallback((id, pinnedState) => run(async () => {
    await api.post(`/api/community/messages/${id}/pin`, { pinned: pinnedState });
    const message = messages.find((m) => m.id === id);
    if (message) {
      upsert([{ ...message, is_pinned: pinnedState }]);
      broadcast(REALTIME_EVENTS.MESSAGE_PINNED, { message: { ...message, is_pinned: pinnedState }, pinned: pinnedState });
    }
  }), [run, messages, upsert, broadcast]);

  const onReport = useCallback((id, reason, details) => run(async () => {
    await api.post(`/api/community/messages/${id}/report`, { reason, details });
  }, 'Report sent. A moderator will review it.'), [run]);

  const onFollow = useCallback((id, following) => run(async () => { await api.post(`/api/community/messages/${id}/follow`, { following }); upsert(messages.map((m) => (m.id === id ? { ...m, followed_by_me: following } : m))); }), [run, messages, upsert]);

  const runSearch = useCallback(async (query) => {
    setSearchQuery(query);
    if (query.trim().length < 2) { setSearchResults(null); return; }
    try {
      // Hits can come from any channel of the community: resolve each hit's
      // channel slug so the link lands on a channel that actually holds it.
      if (channelSlugs === null) {
        api.get(`/api/community/communities/${community.id}/channels`).then((data) => {
          setChannelSlugs(new Map((data.channels || []).map((c) => [c.id, c.slug])));
        }).catch(() => setChannelSlugs(new Map()));
      }
      const data = await api.get(`/api/community/search?communityId=${community.id}&q=${encodeURIComponent(query)}`);
      setSearchResults(data.rows || []);
    } catch (error) { toast.error(describeError(error)); }
  }, [community.id, channelSlugs]);

  const readOnlyReason = !canRead ? 'Join this community to post.'
    : channel.is_locked ? 'This channel is read-only.'
      : channel.kind === 'announcements' && !isStaff ? 'Only tutors and administrators can post announcements.'
        : isModerator ? false : membership?.muted_until && new Date(membership.muted_until) > new Date() ? `You are muted until ${new Date(membership.muted_until).toLocaleString('en-NG')}.` : false;


  if (!canRead) {
    return <div className="flex flex-1 items-center justify-center p-6"><EmptyState icon="🔒" title="Join to see messages" hint="Become a member of this community to read and join the discussion." /></div>;
  }

  return (
    <div className="flex min-h-0 flex-1">
      <div className="flex min-w-0 flex-1 flex-col">
        {pinned.length > 0 && <PinnedBar pinned={pinned} onOpen={(id) => { setThreadId(id); navigateThread?.(id); }} />}
        {searchOpen && (
          <div className="border-b border-slate-200 bg-white px-3 py-2">
            <button type="button" onClick={closeSearch} className="mb-1 text-xs font-semibold text-slate-500 hover:text-slate-700">✕ Close search</button>
            <input autoFocus value={searchQuery} onChange={(event) => runSearch(event.target.value)} placeholder="Search this community…" aria-label="Search messages" className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-brand-blue focus:outline-none" />
            {searchResults && (
              <div className="mt-2 max-h-80 overflow-y-auto rounded-xl border border-slate-200">
                {searchResults.length === 0 ? <p className="px-3 py-3 text-xs text-slate-500">No results for “{searchQuery}”.</p> : searchResults.map((row) => (
                  <button key={row.id} type="button" onClick={() => {
                    setSearchOpen(false);
                    const slug = channelSlugs?.get(row.channel_id) || channel.slug;
                    const target = row.reply_to_id
                      ? `/community/${community.slug}/t/${row.reply_to_id}?m=${row.id}`
                      : `/community/${community.slug}/c/${slug}?m=${row.id}`;
                    router.push(target);
                  }} className="block w-full border-b border-slate-100 px-3 py-2 text-left hover:bg-slate-50">
                    <p className="text-xs font-bold text-slate-700">{row.author_name} <span className="font-normal text-slate-400">· {new Date(row.created_at).toLocaleDateString('en-NG', { day: 'numeric', month: 'short' })}</span></p>
                    <p className="line-clamp-2 text-sm text-slate-600">{row.content}</p>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
        <div ref={listRef} className="flex-1 overflow-y-auto overscroll-contain py-2" role="log" aria-live="polite" aria-label={`${channel.name} messages`}>
          {loading && <div className="flex justify-center py-10"><Spinner /></div>}
          {error && !loading && <EmptyState icon="⚠️" title="Could not load messages" hint={error} />}
          {!loading && !error && messages.length === 0 && <EmptyState icon="👋" title={`This is the start of #${channel.name}`} hint={channel.kind === 'announcements' ? 'Announcements from tutors and administrators will appear here.' : 'Be the first to say something. Ask a question or share a tip.'} />}
          {hasMore && !loading && (
            <div className="flex justify-center py-2">
              <button type="button" onClick={loadOlder} disabled={loadingOlder} className="rounded-full border border-slate-200 bg-white px-4 py-1.5 text-xs font-semibold text-brand-blue shadow-sm disabled:opacity-50">{loadingOlder ? 'Loading…' : 'Load older messages'}</button>
            </div>
          )}
          {groupByDay(messages).map((group) => (
            <div key={group.key}>
              <div className="my-2 flex items-center gap-3 px-4" role="separator" aria-label={group.label}>
                <span className="h-px flex-1 bg-slate-200" /><span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide text-slate-500">{group.label}</span><span className="h-px flex-1 bg-slate-200" />
              </div>
              <ul className="space-y-0.5">
                {group.items.map((message) => (
                  <MessageItem key={message.id} message={message} showQuickReactions={latestMessageIds.has(message.id)} onPollChanged={onPollChanged} isOwn={message.author_id === currentUserId} canModerate={isModerator} isHost={isStaff}
                    onReply={setReplyTo} onOpenThread={(id) => { setThreadId(id); navigateThread?.(id); }} onReport={onReport} onDelete={onDelete} onPin={onPin} onReact={onReact} onEdit={onEdit} lightbox={setLightbox} />
                ))}
              </ul>
            </div>
          ))}
          <div ref={bottomRef} className="h-1" />
          {showJump && newBelow > 0 && (
            <button type="button" onClick={() => { stickToBottom.current = true; bottomRef.current?.scrollIntoView({ block: 'end' }); }} className="sticky bottom-3 left-1/2 z-10 -translate-x-1/2 rounded-full bg-brand-blue px-4 py-1.5 text-xs font-bold text-white shadow-lg">
              {newBelow} new {newBelow === 1 ? 'message' : 'messages'} ↓
            </button>
          )}
        </div>
        {status === 'polling' && <p className="px-4 pb-1 text-[11px] text-slate-400">Live updates are reconnecting — messages refresh automatically.</p>}
        <Composer channel={channel} community={community} onSend={send} onBroadcast={broadcast} disabled={Boolean(readOnlyReason)} disabledReason={readOnlyReason || ''} isStaff={isStaff} replyTo={replyTo} onCancelReply={() => setReplyTo(null)} canUpload={isMember || isStaff}
          canPoll={isStaff && channel.kind !== 'live' && !readOnlyReason} onOpenPoll={() => setPollOpen(true)} />
        <PollDialog open={pollOpen} onClose={() => setPollOpen(false)} channel={channel} onCreated={onPollCreated} />
      </div>
      {threadId && (
        <aside className="hidden w-[380px] shrink-0 border-l border-slate-200 bg-white lg:flex lg:flex-col" aria-label="Thread">
          <ThreadView community={community} channel={channel} rootId={threadId} isStaff={isStaff} isModerator={isModerator} isMember={isMember} membership={membership} onClose={() => { setThreadId(null); navigateThread?.(null); }}
            onMessage={async (body) => { const message = await send(body); broadcast(REALTIME_EVENTS.MESSAGE_NEW, { message }); return message; }}
            onReact={onReact} onDelete={onDelete} onReport={onReport} onOpenThread={(id) => { setThreadId(id); navigateThread?.(id); }} onFollow={onFollow} onPollChanged={onPollChanged} highlightId={initialMessageId} />
        </aside>
      )}
      {lightbox && <ImageLightbox attachment={lightbox} onClose={() => setLightbox(null)} />}
    </div>
  );
}

function PinnedBar({ pinned, onOpen }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="border-b border-amber-100 bg-amber-50/70 px-3 py-1.5 text-xs">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex w-full items-center gap-2 font-semibold text-amber-800">
        <span aria-hidden="true">📌</span> {pinned.length} pinned {pinned.length === 1 ? 'message' : 'messages'} <span className="ml-auto">{open ? '▲' : '▼'}</span>
      </button>
      {open && (
        <ul className="mt-2 space-y-1">
          {pinned.map((message) => (
            <li key={message.id}>
              <button type="button" onClick={() => onOpen(message.reply_to_id || message.id)} className="block w-full rounded-lg bg-white/70 px-2 py-1.5 text-left hover:bg-white">
                <b className="text-slate-800">{message.author_name}</b> <span className="text-slate-600">{message.content.slice(0, 120)}{message.content.length > 120 ? '…' : ''}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
