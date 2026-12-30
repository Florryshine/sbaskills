'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { api, describeError } from '@/lib/community/client';
import { MessageItem } from './MessageItem';
import { Composer } from './Composer';
import { Spinner, EmptyState } from './ui';

/** A thread: the root message plus its replies. Used as a desktop side panel and as the mobile page. */
export function ThreadView({ community, channel, rootId, isStaff, isModerator, isMember, membership, onClose, onMessage, onReact, onDelete, onReport, onFollow, onPollChanged, highlightId }) {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState(null);
  const bottomRef = useRef(null);
  const root = rows.find((r) => r.id === Number(rootId));

  // Land on (and briefly highlight) the message a notification link points at.
  useEffect(() => {
    if (!highlightId || !rows.length) return undefined;
    const node = document.getElementById(`m-${highlightId}`);
    if (!node) return undefined;
    node.scrollIntoView({ block: 'center' });
    node.classList.add('ring-2', 'ring-brand-yellow');
    const timer = setTimeout(() => node.classList.remove('ring-2', 'ring-brand-yellow'), 2500);
    return () => clearTimeout(timer);
  }, [highlightId, rows.length]);
  const applyPoll = (poll) => {
    if (!poll) return;
    setRows((prev) => prev.map((row) => (row.id === poll.message_id ? { ...row, poll } : row)));
    onPollChanged?.(poll);
  };

  const load = useCallback(async (before) => {
    try {
      const data = await api.get(`/api/community/messages/${rootId}/thread${before ? `?before=${before}` : ''}`);
      setRows((prev) => {
        const map = new Map(prev.map((r) => [r.id, r]));
        for (const row of data.rows) map.set(row.id, row);
        return [...map.values()].sort((a, b) => a.id - b.id);
      });
      setHasMore(Boolean(data.hasMore));
      setError(null);
    } catch (err) { setError(describeError(err)); }
    finally { setLoading(false); }
  }, [rootId]);

  useEffect(() => {
    setLoading(true); setRows([]);
    load();
    const timer = setInterval(() => { if (document.visibilityState === 'visible') load(); }, 30000);
    return () => clearInterval(timer);
  }, [load]);

  useEffect(() => { if (rows.length) requestAnimationFrame(() => bottomRef.current?.scrollIntoView({ block: 'nearest' })); }, [rows.length]);

  const send = useCallback(async (body) => {
    const message = await onMessage({ ...body, replyToId: Number(rootId) });
    setRows((prev) => (prev.some((r) => r.id === message.id) ? prev : [...prev, message]));
    return message;
  }, [onMessage, rootId]);

  const handleDelete = useCallback(async (id, reason) => {
    await onDelete(id, reason);
    setRows((prev) => prev.filter((r) => r.id !== id));
  }, [onDelete]);

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-white">
      <div className="flex items-center gap-2 border-b border-slate-200 px-4 py-3">
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-sm font-bold text-slate-900">Thread{root ? ` · ${root.reply_count} ${root.reply_count === 1 ? 'reply' : 'replies'}` : ''}</h2>
          <p className="text-xs text-slate-500">{channel?.name} · {community?.name}</p>
        </div>
        {root && <button type="button" onClick={() => onFollow?.(root.id, !root.followed_by_me)} className={`rounded-full px-3 py-1.5 text-xs font-bold ${root.followed_by_me ? 'bg-brand-blue text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'}`}>{root.followed_by_me ? 'Following' : 'Follow'}</button>}
        {onClose && <button type="button" onClick={onClose} aria-label="Close thread" className="rounded-full p-2 text-slate-500 hover:bg-slate-100">✕</button>}
      </div>
      <div className="flex-1 overflow-y-auto overscroll-contain py-2">
        {loading && <div className="flex justify-center py-10"><Spinner /></div>}
        {error && <EmptyState icon="⚠️" title="Could not load this thread" hint={error} />}
        {hasMore && <div className="flex justify-center py-2"><button type="button" onClick={() => load(rows[0]?.id)} className="rounded-full border border-slate-200 px-4 py-1.5 text-xs font-semibold text-brand-blue">Load earlier replies</button></div>}
        <ul className="space-y-0.5">
          {rows.map((row) => (
            <MessageItem key={row.id} message={row} onPollChanged={applyPoll} isOwn={row.author_id === membership?.user_id} canModerate={isModerator} isHost={isStaff}
              onReact={onReact} onDelete={handleDelete} onReport={onReport} onOpenThread={(id) => id === Number(rootId) ? null : null} lightbox={() => {}} />
          ))}
        </ul>
        <div ref={bottomRef} className="h-1" />
      </div>
      <Composer channel={channel} community={community} onSend={send} isStaff={isStaff} replyTo={root ? { id: root.id, author_name: root.author_name } : { id: Number(rootId), author_name: 'thread' }} onCancelReply={() => {}} disabled={channel?.is_locked} disabledReason="This channel is read-only." canUpload={isMember || isStaff} />
    </div>
  );
}
