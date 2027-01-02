'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { tokenizeMessageContent, DEFAULT_REACTIONS, truncate } from '@/lib/community/shared';
import { Avatar, RoleBadge, timeAgo, fullTime, Modal } from './ui';
import { AttachmentList, ImageLightbox } from './Attachments';
import { PollCard } from './PollCard';
import { ViewersDialog } from './ViewersDialog';

const MENU = {
  report: ['spam', 'abuse', 'harassment', 'cheating', 'off_topic', 'other'],
};

// Mentions are highlighted from the names snapshotted on the message row:
// people (`mention_names`), @everyone (`mention_all`) and groups (`mention_groups`).
export function MessageContent({ message, mentions: legacyMentions = [] }) {
  const people = [
    ...(message.mention_names || []).filter((m) => m && m.name).map((m) => ({ user_id: m.user_id, name: m.name })),
    ...legacyMentions.filter((m) => m && m.name && !(message.mention_names || []).some((x) => x && x.user_id === m.user_id)),
  ];
  const tokens = tokenizeMessageContent(message.content, people, { everyone: Boolean(message.mention_all), groups: message.mention_groups || [] });
  return (
    <div className="whitespace-pre-wrap break-words text-[15px] leading-relaxed text-slate-800">
      {tokens.map((token, index) => {
        if (token.type === 'link') return <a key={index} href={token.value} target="_blank" rel="noopener noreferrer nofollow" className="text-brand-blue underline decoration-blue-200 underline-offset-2 hover:decoration-brand-blue">{token.value}</a>;
        if (token.type === 'mention' && token.scope === 'everyone') return <span key={index} className="rounded-md bg-amber-100 px-1 font-bold text-amber-800" title="Everyone in this community">📣 {token.value}</span>;
        if (token.type === 'mention' && token.scope === 'group') return <span key={index} className="rounded-md bg-purple-100 px-1 font-bold text-purple-800" title="A group in this community">👥 {token.value}</span>;
        if (token.type === 'mention') return <span key={index} className="rounded-md bg-blue-50 px-1 font-semibold text-brand-blue">{token.value}</span>;
        return <span key={index}>{token.value}</span>;
      })}
    </div>
  );
}

export function MessageItem({ message, onReply, onOpenThread, onReport, onDelete, onPin, onReact, onEdit, onPollChanged, canModerate, isOwn, isHost, mentions, lightbox, showQuickReactions = false }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [viewsOpen, setViewsOpen] = useState(false);
  const menuRef = useRef(null);
  useEffect(() => {
    if (!menuOpen) return undefined;
    const close = (event) => { if (!menuRef.current?.contains(event.target)) setMenuOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [menuOpen]);

  const canEdit = isOwn && !message.is_announcement && !message.poll;
  const canDelete = isOwn || canModerate;
  const canPin = canModerate && !message.reply_to_id;
  // viewer_count is computed only for moderators of the community (null for
  // everyone else), so its presence is exactly the permission check.
  const canSeeViews = typeof message.viewer_count === 'number';
  const showMenu = canEdit || canDelete || canPin || onReport || onReact || canSeeViews;

  return (
    <li id={`m-${message.id}`} className={`group relative flex gap-3 px-3 py-1.5 sm:px-4 ${message.is_pinned ? 'bg-yellow-50/60' : ''} ${isHost ? '' : ''}`} data-message-id={message.id}>
      <div className="pt-0.5">
        <Link href="#" onClick={(event) => event.preventDefault()} className="block" aria-label={message.author_name}>
          <Avatar name={message.author_name} src={message.author_avatar_url} size={36} />
        </Link>
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline gap-x-2">
          <span className="text-sm font-bold text-slate-900">{message.author_name}</span>
          <RoleBadge role={message.author_role} />
          {message.is_pinned && <span className="text-[10px] font-bold uppercase tracking-wide text-amber-600">📌 Pinned</span>}
          <time dateTime={message.created_at} title={fullTime(message.created_at)} className="text-xs text-slate-400">{timeAgo(message.created_at)}</time>
          {message.edited_at && <span className="text-xs text-slate-400">(edited)</span>}
        </div>

        {message.reply_preview && !editing && (
          <button type="button" onClick={() => onOpenThread?.(message.reply_preview.id)} className="mt-0.5 flex w-full items-center gap-2 rounded-lg border-l-2 border-blue-300 bg-blue-50/60 px-2 py-1 text-left text-xs text-slate-600 hover:bg-blue-50">
            <span aria-hidden="true">↳</span>
            <span className="truncate"><b className="font-semibold text-slate-700">{message.reply_preview.author_name}</b> {truncate(message.reply_preview.content, 90)}</span>
          </button>
        )}

        {editing ? (
          <EditInline message={message} onCancel={() => setEditing(false)} onSave={async (content) => { await onEdit?.(message.id, content); setEditing(false); }} />
        ) : message.poll ? (
          <PollCard poll={message.poll} onChanged={onPollChanged} />
        ) : (
          <MessageContent message={message} mentions={mentions} />
        )}
        <AttachmentList attachments={message.attachments || []} onOpenImage={(attachment) => lightbox?.(attachment)} />

        {showQuickReactions && <div className="mt-1 flex min-h-[22px] flex-wrap items-center gap-1">
          {Object.entries(message.reactions || {}).map(([emoji, count]) => {
            const mine = (message.my_reactions || []).includes(emoji);
            return (
              <button key={emoji} type="button" onClick={() => onReact?.(message.id, emoji, !mine)} aria-pressed={mine} aria-label={`${count} ${emoji} reactions${mine ? ', you reacted' : ''}`}
                className={`inline-flex h-[22px] min-w-[30px] items-center justify-center gap-1 rounded-full border px-1.5 text-[11px] leading-none transition ${mine ? 'border-brand-blue bg-blue-50 text-brand-blue' : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'}`}>
                <span aria-hidden="true">{emoji}</span> <span className="font-semibold">{count}</span>
              </button>
            );
          })}
          {message.reply_count > 0 && (
            <button type="button" onClick={() => onOpenThread?.(message.id)} className="inline-flex h-[22px] items-center rounded-full border border-slate-200 bg-white px-2 text-[11px] font-semibold text-brand-blue hover:border-brand-blue/40">
              💬 {message.reply_count} {message.reply_count === 1 ? 'reply' : 'replies'}
            </button>
          )}
          {canSeeViews && (
            <button type="button" onClick={() => setViewsOpen(true)} aria-label={`${message.viewer_count} people viewed this message`} title="Who viewed this message"
              className="inline-flex h-[22px] items-center rounded-full border border-slate-200 bg-white px-2 text-[11px] font-semibold text-slate-500 hover:border-brand-blue/40 hover:text-brand-blue">
              👁 {message.viewer_count}
            </button>
          )}
          {message.followed_by_me && <span className="text-[10px] font-bold uppercase tracking-wide text-slate-400">Following</span>}
        </div>}
      </div>

      {showMenu && (
        <div ref={menuRef} className="absolute right-2 top-2 opacity-0 transition group-hover:opacity-100 focus-within:opacity-100 [@media(hover:none)]:opacity-100">
          <button type="button" onClick={() => setMenuOpen((open) => !open)} aria-label="Message actions" aria-expanded={menuOpen} className="min-h-[36px] min-w-[36px] rounded-full p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700">⋯</button>
          {menuOpen && (
            <div className="absolute right-0 z-20 mt-1 w-52 overflow-hidden rounded-xl border border-slate-200 bg-white py-1 text-sm shadow-xl">
              {onReact && <div className="border-b border-slate-100 px-2 py-1.5"><p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-slate-400">Reactions</p>{Object.entries(message.reactions || {}).length > 0 && <div className="mb-1 flex flex-wrap gap-1">{Object.entries(message.reactions).map(([emoji, count]) => { const mine = (message.my_reactions || []).includes(emoji); return <button key={emoji} type="button" onClick={() => onReact(message.id, emoji, !mine)} aria-pressed={mine} className={`rounded-full border px-1.5 py-0.5 text-[11px] ${mine ? 'border-brand-blue bg-blue-50 text-brand-blue' : 'border-slate-200 text-slate-600'}`}>{emoji} {count}</button>; })}</div>}<ReactionPicker onPick={(emoji) => { onReact(message.id, emoji, true); setMenuOpen(false); }} /></div>}
              <MenuItem onClick={() => { onReply?.(message); setMenuOpen(false); }}>↩️ Reply</MenuItem>
              {message.reply_count > 0 || message.reply_to_id ? <MenuItem onClick={() => { onOpenThread?.(message.reply_to_id || message.id); setMenuOpen(false); }}>🧵 Open thread{message.reply_count ? ` (${message.reply_count})` : ''}</MenuItem> : null}
              {canSeeViews && <MenuItem onClick={() => { setViewsOpen(true); setMenuOpen(false); }}>👁 Who viewed ({message.viewer_count})</MenuItem>}
              {canPin && <MenuItem onClick={() => { onPin?.(message.id, !message.is_pinned); setMenuOpen(false); }}>{message.is_pinned ? '📌 Unpin' : '📌 Pin message'}</MenuItem>}
              {canEdit && <MenuItem onClick={() => { setEditing(true); setMenuOpen(false); }}>✏️ Edit</MenuItem>}
              {canDelete && <MenuItem danger onClick={() => { setConfirmDelete(true); setMenuOpen(false); }}>🗑️ {isOwn ? 'Delete' : 'Remove'}</MenuItem>}
              {!isOwn && onReport && <MenuItem danger onClick={() => { setReportOpen(true); setMenuOpen(false); }}>🚩 Report</MenuItem>}
            </div>
          )}
        </div>
      )}

      <ConfirmDialog open={confirmDelete} title={isOwn ? 'Delete this message?' : 'Remove this message?'} hint={isOwn ? 'It will be hidden for everyone. This cannot be undone.' : 'A moderation note is recorded. Enter a reason for the audit trail.'} needsReason={!isOwn} onCancel={() => setConfirmDelete(false)}
        onConfirm={async (reason) => { await onDelete?.(message.id, reason); setConfirmDelete(false); }} />
      <ReportDialog open={reportOpen} onClose={() => setReportOpen(false)} onSubmit={async (reason, details) => { await onReport?.(message.id, reason, details); setReportOpen(false); }} />
      {canSeeViews && <ViewersDialog open={viewsOpen} messageId={message.id} onClose={() => setViewsOpen(false)} />}
    </li>
  );
}

function MenuItem({ children, onClick, danger }) {
  return <button type="button" onClick={onClick} className={`block w-full px-3 py-2 text-left hover:bg-slate-50 ${danger ? 'text-red-600' : 'text-slate-700'}`}>{children}</button>;
}

function EditInline({ message, onSave, onCancel }) {
  const [value, setValue] = useState(message.content);
  return (
    <form onSubmit={(event) => { event.preventDefault(); if (value.trim()) onSave(value); }} className="mt-1 flex flex-col gap-2">
      <textarea value={value} onChange={(event) => setValue(event.target.value)} maxLength={4000} rows={3} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-brand-blue focus:outline-none" />
      <div className="flex gap-2 text-xs">
        <button type="submit" className="rounded-full bg-brand-blue px-3 py-1.5 font-semibold text-white">Save</button>
        <button type="button" onClick={onCancel} className="rounded-full bg-slate-100 px-3 py-1.5 font-semibold text-slate-700">Cancel</button>
      </div>
    </form>
  );
}

export function ConfirmDialog({ open, title, hint, needsReason, onCancel, onConfirm }) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  if (!open) return null;
  return (
    <Modal open={open} onClose={onCancel} title={title} footer={(
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onCancel} className="rounded-full bg-slate-100 px-4 py-2 text-sm font-semibold text-slate-700">Cancel</button>
        <button type="button" disabled={busy || (needsReason && !reason.trim())} onClick={async () => { setBusy(true); try { await onConfirm(reason); } finally { setBusy(false); } }} className="rounded-full bg-red-600 px-4 py-2 text-sm font-bold text-white disabled:opacity-50">Confirm</button>
      </div>
    )}>
      <p className="text-sm text-slate-600">{hint}</p>
      {needsReason && <input value={reason} onChange={(event) => setReason(event.target.value)} placeholder="Reason (shown to moderators)" className="mt-3 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />}
    </Modal>
  );
}

export function ReportDialog({ open, onClose, onSubmit }) {
  const [reason, setReason] = useState('spam');
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  useEffect(() => { if (open) { setDone(false); setDetails(''); } }, [open]);
  if (!open) return null;
  return (
    <Modal open={open} onClose={onClose} title="Report this message" footer={(
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onClose} className="rounded-full bg-slate-100 px-4 py-2 text-sm font-semibold text-slate-700">{done ? 'Close' : 'Cancel'}</button>
        {!done && <button type="button" disabled={busy} onClick={async () => { setBusy(true); try { await onSubmit(reason, details); setDone(true); } finally { setBusy(false); } }} className="rounded-full bg-brand-blue px-4 py-2 text-sm font-bold text-white disabled:opacity-50">Send report</button>}
      </div>
    )}>
      {done ? <p className="text-sm text-slate-600">Thank you. A tutor or moderator will review this message.</p> : (
        <div className="space-y-3">
          <div className="grid gap-2 sm:grid-cols-2">
            {MENU.report.map((value) => (
              <label key={value} className={`flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-2 text-sm ${reason === value ? 'border-brand-blue bg-blue-50 text-brand-blue' : 'border-slate-200 text-slate-700'}`}>
                <input type="radio" name="report-reason" value={value} checked={reason === value} onChange={() => setReason(value)} className="accent-brand-blue" />
                <span className="capitalize">{value.replace('_', ' ')}</span>
              </label>
            ))}
          </div>
          <textarea value={details} onChange={(event) => setDetails(event.target.value)} placeholder="Anything else we should know? (optional)" rows={3} maxLength={1000} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
        </div>
      )}
    </Modal>
  );
}

export function ReactionPicker({ onPick }) {
  return (
    <div className="flex flex-wrap gap-1">
      {DEFAULT_REACTIONS.map((emoji) => (
        <button key={emoji} type="button" onClick={() => onPick(emoji)} className="rounded-full px-2 py-1 text-lg hover:bg-slate-100" aria-label={`React with ${emoji}`}>{emoji}</button>
      ))}
    </div>
  );
}
