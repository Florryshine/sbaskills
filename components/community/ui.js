'use client';

import { useEffect, useState } from 'react';

export function Avatar({ name, src, size = 36, className = '' }) {
  const initials = String(name || '?').trim().split(/\s+/).slice(0, 2).map((p) => p[0]?.toUpperCase() || '').join('') || '?';
  const [failed, setFailed] = useState(false);
  const style = { width: size, height: size, fontSize: Math.max(11, Math.round(size * 0.38)) };
  if (src && !failed) {
    return <img src={src} alt="" onError={() => setFailed(true)} className={`shrink-0 rounded-full object-cover bg-blue-50 ${className}`} style={style} loading="lazy" referrerPolicy="no-referrer" />;
  }
  return (
    <span aria-hidden="true" className={`inline-flex shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-brand-blue to-blue-400 font-bold text-white ${className}`} style={style}>
      {initials}
    </span>
  );
}

export function RoleBadge({ role }) {
  const map = {
    admin: { label: 'Admin', cls: 'bg-red-100 text-red-700' },
    tutor: { label: 'Tutor', cls: 'bg-emerald-100 text-emerald-700' },
    moderator: { label: 'Moderator', cls: 'bg-purple-100 text-purple-700' },
  };
  const item = map[role];
  if (!item) return null;
  return <span className={`ml-1.5 rounded-full px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide ${item.cls}`}>{item.label}</span>;
}

export function timeAgo(input) {
  if (!input) return '';
  const then = new Date(input).getTime();
  if (Number.isNaN(then)) return '';
  const diff = Date.now() - then;
  // Future timestamps (poll deadlines, scheduled events) count down, not up:
  // a deadline 10 minutes out must never read as "now".
  if (diff < -60_000) return `in ${humanInterval(-diff)}`;
  if (diff < 60_000) return 'now';
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h`;
  if (diff < 7 * 86_400_000) return `${Math.floor(diff / 86_400_000)}d`;
  return new Date(input).toLocaleDateString('en-NG', { day: 'numeric', month: 'short' });
}

function humanInterval(ms) {
  if (ms < 3_600_000) return `${Math.max(1, Math.floor(ms / 60_000))}m`;
  if (ms < 86_400_000) return `${Math.floor(ms / 3_600_000)}h`;
  return `${Math.floor(ms / 86_400_000)}d`;
}

export function fullTime(input) {
  if (!input) return '';
  const d = new Date(input);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('en-NG', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
}

/** Splits messages into day groups for date separators. */
export function groupByDay(messages) {
  const groups = [];
  for (const message of messages) {
    const key = new Date(message.created_at).toDateString();
    const last = groups[groups.length - 1];
    if (last && last.key === key) last.items.push(message);
    else groups.push({ key, label: dayLabel(message.created_at), items: [message] });
  }
  return groups;
}

function dayLabel(input) {
  const d = new Date(input);
  const today = new Date().toDateString();
  const yesterday = new Date(Date.now() - 86_400_000).toDateString();
  if (d.toDateString() === today) return 'Today';
  if (d.toDateString() === yesterday) return 'Yesterday';
  return d.toLocaleDateString('en-NG', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
}

export function Spinner({ className = '' }) {
  return <span aria-label="Loading" className={`inline-block h-4 w-4 animate-spin rounded-full border-2 border-blue-200 border-t-brand-blue ${className}`} />;
}

export function EmptyState({ icon = '💬', title, hint, action }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 px-6 py-12 text-center text-slate-500">
      <span className="text-3xl" aria-hidden="true">{icon}</span>
      <p className="text-sm font-semibold text-slate-700">{title}</p>
      {hint && <p className="max-w-xs text-xs leading-relaxed">{hint}</p>}
      {action}
    </div>
  );
}

export function UnreadBadge({ count }) {
  if (!count) return null;
  return (
    <span className="min-w-[20px] rounded-full bg-red-600 px-1.5 text-center text-[11px] font-bold leading-5 text-white" aria-label={`${count} unread`}>
      {count > 99 ? '99+' : count}
    </span>
  );
}

/** Opens a URL in a new tab safely. */
export function safeOpen(url) {
  if (/^https?:\/\//i.test(url)) window.open(url, '_blank', 'noopener,noreferrer');
}

export function useMediaQuery(query) {
  const [matches, setMatches] = useState(false);
  useEffect(() => {
    const mql = window.matchMedia(query);
    const onChange = () => setMatches(mql.matches);
    onChange();
    mql.addEventListener('change', onChange);
    return () => mql.removeEventListener('change', onChange);
  }, [query]);
  return matches;
}

export function Modal({ open, onClose, title, children, footer }) {
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event) => { if (event.key === 'Escape') onClose?.(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-slate-900/60 p-0 sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-label={title} onClick={onClose}>
      <div className="flex max-h-[92dvh] w-full max-w-lg flex-col rounded-t-3xl bg-white shadow-2xl sm:rounded-2xl" onClick={(event) => event.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
          <h2 className="text-base font-bold text-brand-dark">{title}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-full p-2 text-slate-500 hover:bg-slate-100">✕</button>
        </div>
        <div className="overflow-y-auto px-4 py-3">{children}</div>
        {footer && <div className="border-t border-slate-100 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3">{footer}</div>}
      </div>
    </div>
  );
}
