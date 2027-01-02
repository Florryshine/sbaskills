'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { api, uploadCommunityFile, describeError } from '@/lib/community/client';
import { compressCommunityImage, startCompressedVoiceRecording } from '@/lib/community/media-compression.mjs';
import { ATTACHMENT_POLICY, COMMUNITY_LIMITS, normalizeAttachmentMime } from '@/lib/community/shared';\n\nconst QUICK_STICKERS = [\n  { emoji: '🙋', label: 'I have a question' }, { emoji: '😕', label: "I don't understand" },\n  { emoji: '👍', label: 'Good' }, { emoji: '💡', label: 'I understand' },\n  { emoji: '👏', label: 'Clapping' }, { emoji: '🔥', label: 'Fire' },\n  { emoji: '😊', label: 'Happy' }, { emoji: '😂', label: 'Laugh' },\n];
import { PendingAttachment } from './Attachments';

const ACCEPT = Object.values(ATTACHMENT_POLICY).flatMap((p) => p.mimes).join(',');
const MAX_RECORDING_MS = 5 * 60 * 1000;

export function Composer({ channel, community, onSend, onBroadcast, disabled, disabledReason, isStaff, replyTo, onCancelReply, slowModeUntil, canUpload = true, canPoll = false, onOpenPoll }) {
  const [value, setValue] = useState('');
  const [sending, setSending] = useState(false);\n  const [stickerOpen, setStickerOpen] = useState(false);
  const [attachments, setAttachments] = useState([]);
  const attachmentSlotsRef = useRef(0);
  useEffect(() => { attachmentSlotsRef.current = attachments.length; }, [attachments.length]);
  const reserveAttachmentSlot = () => {
    if (attachmentSlotsRef.current >= COMMUNITY_LIMITS.attachmentsPerMessage) return false;
    attachmentSlotsRef.current += 1;
    return true;
  };
  const releaseAttachmentSlot = () => { attachmentSlotsRef.current = Math.max(0, attachmentSlotsRef.current - 1); };
  const [recording, setRecording] = useState(null);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [mentionQuery, setMentionQuery] = useState(null);
  const [mentionResults, setMentionResults] = useState([]);
  const [mentionIndex, setMentionIndex] = useState(0);
  const [groups, setGroups] = useState([]);
  const textareaRef = useRef(null);
  const fileRef = useRef(null);
  const recorderRef = useRef(null);
  const recordTimerRef = useRef(null);
  const isCoarse = typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches;
  const readOnly = Boolean(disabled);
  const maxMentions = COMMUNITY_LIMITS.mentionsPerMessage;

  useEffect(() => () => { recorderRef.current?.cancel?.(); clearInterval(recordTimerRef.current); }, []);

  // @everyone and @group are mass mentions: only tutors/admins are offered them.
  // The list is refreshed whenever the picker opens on stale data, so a group
  // created a moment ago can be mentioned right away.
  const groupsRef = useRef({ list: [], at: 0 });
  const loadGroups = useCallback(async () => {
    if (!isStaff) return [];
    try {
      const data = await api.get(`/api/community/communities/${community.id}/groups`);
      groupsRef.current = { list: data.groups || [], at: Date.now() };
    } catch { /* keep the previous list */ }
    setGroups(groupsRef.current.list);
    return groupsRef.current.list;
  }, [community.id, isStaff]);
  useEffect(() => { groupsRef.current = { list: [], at: 0 }; loadGroups(); }, [loadGroups]);

  const announceTyping = useRef(0);

  const addFiles = useCallback(async (files) => {
    const room = Math.max(0, COMMUNITY_LIMITS.attachmentsPerMessage - attachmentSlotsRef.current);
    const picked = [...files].slice(0, room);
    if (files.length > room) toast.warning(`You can attach at most ${COMMUNITY_LIMITS.attachmentsPerMessage} files.`, { duration: 4000 });
    picked.forEach(() => reserveAttachmentSlot());
    for (const originalFile of picked) {
      const pending = { id: Math.random().toString(36).slice(2), kind: 'file', name: originalFile.name, mime: originalFile.type, size: originalFile.size, preview: originalFile.type.startsWith('image/') ? URL.createObjectURL(originalFile) : null, progress: 0 };
      setAttachments((prev) => [...prev, pending]);
      try {
        // Resize and encode still photos before asking the server for an R2 URL.
        // GIFs and non-image documents are intentionally left untouched.
        const file = await compressCommunityImage(originalFile);
        if (file !== originalFile) {
          setAttachments((prev) => prev.map((a) => (a.id === pending.id ? {
            ...a,
            name: file.name,
            mime: file.type,
            size: file.size,
            preview: URL.createObjectURL(file),
          } : a)));
        }
        const uploaded = await uploadCommunityFile({ communityId: community.id, file, onProgress: (p) => setAttachments((prev) => prev.map((a) => (a.id === pending.id ? { ...a, progress: p } : a))) });
        setAttachments((prev) => prev.map((a) => (a.id === pending.id ? { ...a, ...uploaded, url: uploaded.url, progress: 100, error: null } : a)));
      } catch (error) {
        releaseAttachmentSlot();
        setAttachments((prev) => prev.filter((a) => a.id !== pending.id));
        toast.error(describeError(error), { duration: 4000 });
      }
    }
  }, [community.id]);

  const startRecording = async () => {
    try {
      const recorder = startCompressedVoiceRecording();
      const { mime } = await recorder.start();
      recorderRef.current = recorder;
      setRecordSeconds(0);
      setRecording({ mime });
      const started = Date.now();
      recordTimerRef.current = setInterval(() => {
        const seconds = Math.round((Date.now() - started) / 1000);
        setRecordSeconds(seconds);
        if (Date.now() - started > MAX_RECORDING_MS) stopRecording();
      }, 500);
    } catch (error) {
      toast.error(describeError(error), { duration: 4000 });
    }
  };

  const stopRecording = async () => {
    clearInterval(recordTimerRef.current);
    const recorder = recorderRef.current;
    recorderRef.current = null;
    setRecording(null);
    if (!recorder) return;
    let reserved = false;
    let pendingId = null;
    try {
      const blob = await recorder.stop();
      if (!blob.size) return;
      const mime = normalizeAttachmentMime(recorder.mimeType || blob.type) || 'audio/webm';
      if (!ATTACHMENT_POLICY.audio.mimes.includes(mime)) throw new Error('This browser produced an unsupported audio format. Please try another browser.');
      if (!reserveAttachmentSlot()) { toast.warning(`You can attach at most ${COMMUNITY_LIMITS.attachmentsPerMessage} files.`, { duration: 4000 }); return; }
      reserved = true;
      const extension = mime === 'audio/mp4' ? 'm4a' : mime === 'audio/mpeg' ? 'mp3' : mime === 'audio/ogg' ? 'ogg' : mime === 'audio/wav' || mime === 'audio/x-wav' ? 'wav' : 'webm';
      const file = new File([blob], `voice-note-${Date.now()}.${extension}`, { type: mime });
      const pending = { id: Math.random().toString(36).slice(2), kind: 'audio', name: 'Voice note', mime: file.type, size: file.size, progress: 0 };
      pendingId = pending.id;
      setAttachments((prev) => [...prev, pending]);
      const uploaded = await uploadCommunityFile({ communityId: community.id, file, onProgress: (p) => setAttachments((prev) => prev.map((a) => (a.id === pending.id ? { ...a, progress: p } : a))) });
      setAttachments((prev) => prev.map((a) => (a.id === pending.id ? { ...a, ...uploaded, progress: 100, duration: Math.max(1, recordSeconds) } : a)));
    } catch (error) {
      if (reserved) releaseAttachmentSlot();
      if (pendingId) setAttachments((prev) => prev.filter((a) => a.id !== pendingId));
      toast.error(describeError(error), { duration: 4000 });
    }
  };

  const onChange = (event) => {
    const next = event.target.value;
    setValue(next);
    const cursor = event.target.selectionStart;
    const before = next.slice(0, cursor);
    const match = before.match(/@([\w.]*)$/);
    if (match && !readOnly) {
      setMentionQuery(match[1]);
      setMentionIndex(0);
      const query = match[1].toLowerCase();
      const massOptions = (list) => (isStaff ? [
        ...(query === '' || 'everyone'.startsWith(query) ? [{ type: 'everyone', key: 'everyone', name: 'everyone' }] : []),
        ...list.filter((g) => g.name.toLowerCase().includes(query)).map((g) => ({ type: 'group', key: g.id, id: g.id, name: g.name })),
      ] : []);
      const mass = massOptions(groupsRef.current.list);
      setMentionResults(mass);
      const run = async () => {
        try {
          let latest = mass;
          if (isStaff && Date.now() - groupsRef.current.at > 60_000) latest = massOptions(await loadGroups());
          const data = await api.get(`/api/community/members?communityId=${community.id}&q=${encodeURIComponent(query)}&limit=6`);
          setMentionResults([...latest, ...(data.members || []).map((m) => ({ type: 'member', key: m.user_id, ...m }))]);
        } catch { if (!mass.length) setMentionResults([]); }
      };
      run();
    } else {
      setMentionQuery(null);
      setMentionResults([]);
    }
    // Typing hints are throttled and only sent while a realtime channel exists.
    if (onBroadcast && Date.now() - announceTyping.current > 2000) {
      announceTyping.current = Date.now();
      onBroadcast('typing', { userId: 'me', name: 'typing' });
    }
  };

  const insertMention = (item) => {
    const cursor = textareaRef.current?.selectionStart ?? value.length;
    const before = value.slice(0, cursor).replace(/@[\w.]*$/, '');
    const after = value.slice(cursor);
    if (item.type !== 'member') {
      // Mass mentions need no lookup: the text itself is the mention.
      pickedMentions.current = pickedMentions.current.filter((m) => m.key !== item.key);
      pickedMentions.current.push(item);
    }
    const insert = `@${item.type === 'member' ? item.full_name : item.name} `;
    setValue(before + insert + after);
    setMentionQuery(null);
    setMentionResults([]);
    textareaRef.current?.focus();
    requestAnimationFrame(() => { if (textareaRef.current) textareaRef.current.selectionStart = textareaRef.current.selectionEnd = (before + insert).length; });
  };

  // Mentions are the people/groups inserted through the picker whose @text is
  // still present in the final message (a deleted @Name is not a mention).
  const collectMentions = (content) => {
    const present = pickedMentions.current.filter((m) => content.includes(`@${m.type === 'member' ? m.full_name : m.name}`));
    pickedMentions.current = present;
    return {
      mentionUserIds: present.filter((m) => m.type === 'member').map((m) => m.user_id).slice(0, maxMentions),
      mentionGroupIds: isStaff ? present.filter((m) => m.type === 'group').map((m) => m.id) : [],
      mentionAll: isStaff && present.some((m) => m.type === 'everyone'),
    };
  };
  const pickedMentions = useRef([]);

  const submit = async () => {
    if (sending || readOnly || cooldownSeconds > 0) return;
    const ready = attachments.filter((a) => a.url);
    const content = value.trim();
    if (!content && ready.length === 0) return;
    if (ready.length !== attachments.length) { toast.message('Please wait for your attachments to finish uploading.'); return; }
    setSending(true);
    try {
      const message = await onSend({ content, attachments: ready.map(({ kind, url, name, mime, size, width, height, duration }) => ({ kind, url, name, mime, size, width, height, duration })), replyToId: replyTo?.id || null, ...collectMentions(content) });
      onBroadcast?.('message:new', { message });
      setValue('');
      setAttachments([]);
      attachmentSlotsRef.current = 0;
      pickedMentions.current = [];
      if (channel?.slow_mode_seconds && !isStaff) setSlowUntil(Date.now() + channel.slow_mode_seconds * 1000);
    } catch (error) {
      const err = describeError(error);
      toast.error(err, { duration: 4000 });
      if (err.includes('characters') && textareaRef.current) textareaRef.current.focus();
    } finally {
      setSending(false);
    }
  };

  const [slowUntil, setSlowUntil] = useState(slowModeUntil || null);
  const [cooldownSeconds, setCooldownSeconds] = useState(0);
  useEffect(() => {
    if (!slowUntil) { setCooldownSeconds(0); return undefined; }
    const tick = () => {
      const left = Math.max(0, Math.ceil((slowUntil - Date.now()) / 1000));
      setCooldownSeconds(left);
      if (left === 0) setSlowUntil(null);
    };
    tick();
    const timer = setInterval(tick, 500);
    return () => clearInterval(timer);
  }, [slowUntil]);
  useEffect(() => { if (slowModeUntil) setSlowUntil(slowModeUntil); }, [slowModeUntil]);

  const onKeyDown = (event) => {
    if (mentionQuery !== null && mentionResults.length) {
      if (event.key === 'ArrowDown') { event.preventDefault(); setMentionIndex((i) => (i + 1) % mentionResults.length); return; }
      if (event.key === 'ArrowUp') { event.preventDefault(); setMentionIndex((i) => (i - 1 + mentionResults.length) % mentionResults.length); return; }
      if (event.key === 'Enter' || event.key === 'Tab') { event.preventDefault(); insertMention(mentionResults[mentionIndex]); return; }
      if (event.key === 'Escape') { setMentionQuery(null); setMentionResults([]); return; }
    }
    if (event.key === 'Enter' && !event.shiftKey && !isCoarse) { event.preventDefault(); submit(); }
  };

  const remaining = COMMUNITY_LIMITS.messageMaxLength - value.length;
  return (
    <div className="border-t border-slate-200 bg-white px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2 sm:px-4">
      {replyTo && (
        <div className="mb-2 flex items-center gap-2 rounded-xl border-l-2 border-brand-blue bg-blue-50 px-3 py-1.5 text-xs text-slate-600">
          <span aria-hidden="true">↳</span>
          <span className="min-w-0 flex-1 truncate">Replying to <b className="text-slate-800">{replyTo.author_name}</b></span>
          <button type="button" onClick={onCancelReply} aria-label="Cancel reply" className="rounded-full p-1 text-slate-500 hover:bg-slate-200">✕</button>
        </div>
      )}
      {(attachments.length > 0 || recording) && (
        <div className="mb-2 flex flex-wrap gap-2">
          {attachments.map((attachment) => (
            <PendingAttachment key={attachment.id} attachment={attachment} progress={attachment.progress} onRemove={() => { releaseAttachmentSlot(); setAttachments((prev) => prev.filter((a) => a.id !== attachment.id)); }} />
          ))}
          {recording && (
            <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700" role="status" aria-live="polite">
              <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-red-600" aria-hidden="true" /> Recording voice note… {Math.floor(recordSeconds / 60)}:{String(recordSeconds % 60).padStart(2, '0')}
            </div>
          )}
        </div>
      )}
      {mentionQuery !== null && (
        <div className="mb-2 rounded-xl border border-slate-200 bg-white p-1 shadow-lg" role="listbox" aria-label="Mention a member">
          {mentionResults.length === 0 ? <p className="px-3 py-2 text-xs text-slate-500">No members match “{mentionQuery}”.</p> : mentionResults.map((item, index) => (
            <button key={item.key} type="button" role="option" aria-selected={index === mentionIndex} onMouseDown={(event) => { event.preventDefault(); if (item.type === 'member') { pickedMentions.current = pickedMentions.current.filter((m) => m.key !== item.key); pickedMentions.current.push(item); } insertMention(item); }}
              className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm ${index === mentionIndex ? 'bg-blue-50 text-brand-blue' : 'text-slate-700'}`}>
              {item.type === 'everyone' && <span className="text-xs">📣 <b>everyone</b> <span className="font-normal text-slate-400">— notify all members</span></span>}
              {item.type === 'group' && <span className="text-xs">👥 <b>{item.name}</b> <span className="font-normal text-slate-400">— notify this group</span></span>}
              {item.type === 'member' && <><span className="font-semibold">{item.full_name}</span>{item.member_role === 'moderator' && <span className="text-[10px] font-bold uppercase text-purple-600">Moderator</span>}</>}
            </button>
          ))}
        </div>
      )}
      {stickerOpen && !readOnly && <div className="mb-2 rounded-xl border border-slate-200 bg-white p-2 shadow-sm" aria-label="Quick stickers"><div className="grid grid-cols-4 gap-1 sm:grid-cols-8">{QUICK_STICKERS.map((sticker) => <button key={sticker.label} type="button" onClick={() => { setValue((current) => `${current}${current && !current.endsWith(' ') ? ' ' : ''}${sticker.emoji}`); setStickerOpen(false); textareaRef.current?.focus(); }} title={sticker.label} aria-label={sticker.label} className="flex min-w-0 flex-col items-center rounded-lg px-1 py-1 hover:bg-blue-50"><span className="text-xl">{sticker.emoji}</span><span className="text-[9px] leading-tight text-slate-500">{sticker.label}</span></button>)}</div><p className="mt-1 text-[10px] text-slate-400">Sent as lightweight text — no image upload.</p></div>}\n      <div className="flex items-end gap-2">
        {!readOnly && <button type="button" onClick={() => setStickerOpen((open) => !open)} aria-expanded={stickerOpen} aria-label="Open quick stickers" title="Quick stickers" className="h-11 w-11 shrink-0 rounded-full text-xl text-slate-600 hover:bg-slate-100">😊</button>}\n        {canPoll && (
          <button type="button" onClick={onOpenPoll} aria-label="Create a poll" title="Create a poll" className="inline-flex h-11 w-11 shrink-0 items-center justify-center gap-1 rounded-full border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600 hover:border-brand-blue/40 hover:bg-blue-50 hover:text-brand-blue sm:w-auto sm:gap-1 sm:px-3"><span aria-hidden="true">📊</span><span className="hidden sm:inline">Poll</span></button>
        )}
        {canUpload && !readOnly && (
          <>
            <input ref={fileRef} type="file" accept={ACCEPT} multiple className="hidden" onChange={(event) => { addFiles([...event.target.files]); event.target.value = ''; }} data-testid="file-input" />
            <button type="button" onClick={() => fileRef.current?.click()} aria-label="Attach a photo or document" className="h-11 w-11 shrink-0 rounded-full text-slate-600 hover:bg-slate-100 hover:text-brand-blue">📎</button>
          </>
        )}
        <div className="relative min-w-0 flex-1">
          <textarea
            ref={textareaRef}
            value={value}
            onChange={onChange}
            onKeyDown={onKeyDown}
            rows={1}
            maxLength={COMMUNITY_LIMITS.messageMaxLength}
            placeholder={readOnly ? disabledReason : (channel?.kind === 'announcements' && isStaff ? 'Write an announcement…' : 'Message…')}
            aria-label="Message"
            readOnly={readOnly}
            className="max-h-40 min-h-[44px] w-full resize-none rounded-2xl border border-slate-300 bg-slate-50 px-4 py-2.5 text-[15px] leading-6 text-slate-800 placeholder:text-slate-400 focus:border-brand-blue focus:bg-white focus:outline-none disabled:cursor-not-allowed"
            onInput={(event) => { event.target.style.height = 'auto'; event.target.style.height = `${Math.min(event.target.scrollHeight, 160)}px`; }}
          />
        </div>
        {canUpload && !readOnly && (
          recording ? (
            <button type="button" onClick={stopRecording} aria-label="Stop recording" className="h-11 w-11 shrink-0 rounded-full bg-red-600 text-white shadow-sm">■</button>
          ) : (
            <button type="button" onClick={startRecording} aria-label="Record a voice note" className="h-11 w-11 shrink-0 rounded-full text-slate-600 hover:bg-slate-100 hover:text-brand-blue">🎙️</button>
          )
        )}
        {!readOnly && (
          <button type="button" onClick={submit} disabled={sending || cooldownSeconds > 0 || (!value.trim() && attachments.length === 0)} aria-label="Send message" data-testid="send-button"
            className="h-11 w-11 shrink-0 rounded-full bg-brand-blue text-white shadow-sm disabled:opacity-40">
            {sending ? '…' : cooldownSeconds > 0 ? cooldownSeconds : '➤'}
          </button>
        )}
      </div>
      <div className="mt-1 flex items-center justify-between px-1 text-[11px] text-slate-400" aria-live="polite">
        <span>{readOnly ? disabledReason : cooldownSeconds > 0 ? `Slow mode: wait ${cooldownSeconds}s` : 'Enter to send · Shift+Enter for a new line'}</span>
        {remaining < 400 && <span className={remaining < 0 ? 'font-bold text-red-600' : ''}>{remaining} left</span>}
      </div>
      <div className="mt-1 flex flex-wrap gap-1 sm:hidden" aria-label="Quick reactions">
        {['👍', '❤️', '😂', '🎉', '🙏'].map((emoji) => (
          <button key={emoji} type="button" onClick={() => { setValue((v) => v + emoji); textareaRef.current?.focus(); }} className="min-h-[40px] min-w-[40px] rounded-full px-2 py-1 text-base" aria-label={`Add ${emoji}`}>{emoji}</button>
        ))}
      </div>
    </div>
  );
}
