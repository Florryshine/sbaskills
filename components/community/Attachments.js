'use client';

import { useState } from 'react';
import { formatBytes } from '@/lib/community/client';
import { safeOpen } from './ui';

const FILE_ICONS = [
  [/pdf/i, '📕', 'PDF'],
  [/word|doc/i, '📘', 'DOC'],
  [/powerpoint|ppt|presentation/i, '🗂️', 'PPT'],
  [/excel|sheet|xls/i, '📊', 'XLS'],
  [/zip/i, '🗜️', 'ZIP'],
  [/audio/i, '🎙️', 'AUDIO'],
  [/text|txt/i, '📝', 'TXT'],
];

function fileMeta(attachment) {
  const found = FILE_ICONS.find(([re]) => re.test(attachment.mime || '') || re.test(attachment.name || ''));
  return found ? { icon: found[1], label: found[2] } : { icon: '📄', label: 'FILE' };
}

export function AttachmentCard({ attachment, onOpenImage }) {
  if (attachment.kind === 'image') {
    return (
      <button type="button" onClick={() => onOpenImage?.(attachment)} className="group relative block max-h-80 overflow-hidden rounded-xl border border-slate-200 bg-slate-50 text-left">
        <img src={attachment.url} alt={attachment.name || 'Shared image'} loading="lazy" referrerPolicy="no-referrer" className="max-h-80 w-auto max-w-full object-cover transition group-hover:opacity-95" style={{ aspectRatio: attachment.width && attachment.height ? `${attachment.width} / ${attachment.height}` : undefined }} />
      </button>
    );
  }
  if (attachment.kind === 'audio') {
    return (
      <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-blue-50/60 px-3 py-2">
        <span className="text-xl" aria-hidden="true">🎙️</span>
        <audio controls src={attachment.url} preload="metadata" className="h-9 w-full min-w-0" />
        {attachment.duration ? <span className="shrink-0 text-xs font-semibold text-slate-500">{Math.round(attachment.duration)}s</span> : null}
      </div>
    );
  }
  const meta = fileMeta(attachment);
  return (
    <button type="button" onClick={() => safeOpen(attachment.url)} className="flex w-full max-w-sm items-center gap-3 rounded-xl border border-slate-200 bg-white px-3 py-2 text-left transition hover:border-brand-blue/50 hover:bg-blue-50/50">
      <span className="text-2xl" aria-hidden="true">{meta.icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-semibold text-slate-800">{attachment.name || 'Attachment'}</span>
        <span className="block text-xs text-slate-500">{meta.label} · {formatBytes(attachment.size)}</span>
      </span>
      <span className="text-xs font-bold text-brand-blue">Open</span>
    </button>
  );
}

export function AttachmentList({ attachments = [], onOpenImage }) {
  if (!attachments?.length) return null;
  return (
    <div className="mt-1.5 flex flex-col gap-2">
      {attachments.map((attachment, index) => (
        <AttachmentCard key={`${attachment.url}-${index}`} attachment={attachment} onOpenImage={onOpenImage} />
      ))}
    </div>
  );
}

export function ImageLightbox({ attachment, onClose }) {
  const [zoom, setZoom] = useState(false);
  if (!attachment) return null;
  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/90 p-4" role="dialog" aria-modal="true" aria-label="Image preview" onClick={zoom ? undefined : onClose}>
      <button type="button" aria-label={zoom ? 'Zoom out' : 'Zoom in'} className="absolute right-4 top-[max(1rem,env(safe-area-inset-top))] z-10 min-h-[44px] rounded-full bg-white/20 px-4 py-2 text-xs font-bold text-white" onClick={(event) => { event.stopPropagation(); setZoom((z) => !z); }}>
        {zoom ? 'Zoom out' : 'Zoom in'}
      </button>
      {/* Zoomed images pan inside a scrollable container: on a phone a plain
          scale transform crops the image to its centre with no way to move. */}
      <div className="flex max-h-[92dvh] w-full items-center justify-center overflow-auto" onClick={(event) => event.stopPropagation()}>
        <img
          src={attachment.url}
          alt={attachment.name || 'Shared image'}
          onClick={(event) => { event.stopPropagation(); setZoom((z) => !z); }}
          className={`transition-transform duration-200 ${zoom ? 'max-w-none cursor-zoom-out scale-[2]' : 'max-h-[92dvh] max-w-full cursor-zoom-in'}`}
        />
      </div>
      <button type="button" onClick={onClose} className="absolute bottom-[max(1.5rem,env(safe-area-inset-bottom))] left-1/2 -translate-x-1/2 min-h-[44px] rounded-full bg-white px-5 py-2.5 text-sm font-bold text-slate-800">Close</button>
    </div>
  );
}

/** Chip preview inside the composer while uploading / before sending. */
export function PendingAttachment({ attachment, onRemove, progress }) {
  const meta = fileMeta(attachment);
  return (
    <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs">
      {attachment.kind === 'image' && attachment.preview ? (
        <img src={attachment.preview} alt="" className="h-10 w-10 rounded-lg object-cover" />
      ) : (
        <span className="text-xl" aria-hidden="true">{attachment.kind === 'audio' ? '🎙️' : meta.icon}</span>
      )}
      <div className="min-w-0">
        <p className="max-w-[160px] truncate font-semibold text-slate-700">{attachment.name}</p>
        <p className="text-slate-500">{progress !== undefined && progress < 100 ? `Uploading… ${progress}%` : progress === 100 || attachment.url ? 'Ready' : formatBytes(attachment.size)}</p>
      </div>
      <button type="button" onClick={onRemove} aria-label="Remove attachment" className="ml-auto rounded-full p-1 text-slate-400 hover:bg-slate-200 hover:text-slate-700">✕</button>
    </div>
  );
}
