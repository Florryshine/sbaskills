'use client';

// Browser-side data layer for the community: API calls, realtime (Supabase
// Broadcast per chat channel, with fetch-based catch-up as the source of
// truth), unread summaries, direct-to-R2 uploads and voice-note recording.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createBrowserClient } from '@/lib/supabase';
import { REALTIME_EVENTS, realtimeChannelName, CLIENT_TIMING, CommunityError, normalizeAttachmentMime, resolveAttachmentMime } from './shared.js';

export class ApiError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function request(method, url, body) {
  const response = await fetch(url, {
    method,
    headers: body !== undefined ? { 'content-type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
    credentials: 'same-origin',
  });
  let data = null;
  try { data = await response.json(); } catch { data = null; }
  if (!response.ok) throw new ApiError(response.status, data?.code || 'error', data?.error || 'Something went wrong. Please try again.');
  return data;
}

export const api = {
  get: (url) => request('GET', url),
  post: (url, body = {}) => request('POST', url, body),
  patch: (url, body = {}) => request('PATCH', url, body),
  delete: (url, body = {}) => request('DELETE', url, body),
};

export const realtimeEnabled = () => {
  const mode = process.env.NEXT_PUBLIC_COMMUNITY_REALTIME || 'broadcast';
  return mode !== 'poll' && typeof window !== 'undefined';
};

// ---------------------------------------------------------------------------
// File uploads
// ---------------------------------------------------------------------------

export async function uploadCommunityFile({ communityId, file, onProgress }) {
  const type = resolveAttachmentMime(file.type, file.name) || 'application/octet-stream';
  if (!type || type === 'application/octet-stream') throw new ApiError(400, 'unsupported_type', 'This file format is not supported. Please choose a JPG, PNG, WebP, GIF or AVIF image, or a supported document.');
  const supportedImage = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif'].includes(type);
  if (type.startsWith('image/') && !supportedImage) throw new ApiError(400, 'unsupported_type', 'This photo format is not supported yet. Please save or share it as JPG or PNG, then try again.');
  const signed = await api.post('/api/community/uploads', { communityId, contentType: type, size: file.size });
  await new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', signed.uploadUrl, true);
    xhr.setRequestHeader('Content-Type', type);
    xhr.upload.onprogress = (event) => { if (onProgress && event.lengthComputable) onProgress(Math.round((event.loaded / event.total) * 100)); };
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new ApiError(xhr.status, 'upload_failed', 'The upload did not complete. Please try again.')));
    xhr.onerror = () => reject(new ApiError(0, 'upload_failed', 'Network error during upload. Please try again.'));
    xhr.send(file);
  });
  const attachment = { kind: signed.kind, url: signed.publicUrl, name: file.name || 'file', mime: type, size: file.size };
  if (signed.kind === 'image') {
    const dims = await new Promise((resolve) => {
      const img = new Image();
      img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight });
      img.onerror = () => resolve(null);
      img.src = URL.createObjectURL(file);
    });
    if (dims) Object.assign(attachment, dims);
  }
  return attachment;
}

// Record a voice note with MediaRecorder. Returns { attachment, blob }.
export function startVoiceRecording() {
  if (typeof MediaRecorder === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    throw new ApiError(0, 'unsupported', 'Voice notes are not supported in this browser.');
  }
  let recorder;
  let stream;
  let stopped;
  const chunks = [];
  const start = async () => {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const mime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'].find((m) => MediaRecorder.isTypeSupported(m)) || '';
    recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
    recorder.ondataavailable = (event) => { if (event.data?.size) chunks.push(event.data); };
    stopped = new Promise((resolve) => { recorder.onstop = resolve; });
    recorder.start(250);
    return { mime: recorder.mimeType || mime || 'audio/webm' };
  };
  const stop = async () => {
    if (recorder && recorder.state !== 'inactive') recorder.stop();
    if (stopped) await stopped;
    stream?.getTracks().forEach((track) => track.stop());
    const blob = new Blob(chunks, { type: recorder?.mimeType || 'audio/webm' });
    return blob;
  };
  const cancel = () => { try { recorder?.stop(); } catch { /* noop */ } stream?.getTracks().forEach((track) => track.stop()); };
  return { start, stop, cancel, get mimeType() { return recorder?.mimeType || ''; } };
}

export function formatBytes(bytes) {
  if (!bytes) return '0 KB';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

// ---------------------------------------------------------------------------
// Data hooks
// ---------------------------------------------------------------------------

export function useCommunityData() {
  const [communities, setCommunities] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [unread, setUnread] = useState([]);

  const loadCommunities = useCallback(async () => {
    try {
      const data = await api.get('/api/community/communities');
      setCommunities(data.communities || []);
      setError(null);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  const loadUnread = useCallback(async () => {
    try {
      const data = await api.get('/api/community/unread');
      setUnread(data.channels || []);
    } catch { /* best-effort */ }
  }, []);

  useEffect(() => {
    loadCommunities();
    loadUnread();
    const onVisible = () => { if (document.visibilityState === 'visible') loadUnread(); };
    document.addEventListener('visibilitychange', onVisible);
    const timer = setInterval(() => { if (document.visibilityState === 'visible') loadUnread(); }, CLIENT_TIMING.unreadIntervalMs);
    return () => { document.removeEventListener('visibilitychange', onVisible); clearInterval(timer); };
  }, [loadCommunities, loadUnread]);

  const unreadByChannel = useMemo(() => {
    const map = new Map();
    for (const row of unread) map.set(row.channel_id, row);
    return map;
  }, [unread]);
  const unreadByCommunity = useMemo(() => {
    const map = new Map();
    for (const row of unread) map.set(row.community_id, (map.get(row.community_id) || 0) + Math.min(row.unread_count, 100));
    return map;
  }, [unread]);

  return { communities, loading, error, reload: loadCommunities, unread, unreadByChannel, unreadByCommunity, refreshUnread: loadUnread };
}

/** Messages of one channel: initial page, older pages, live updates + catch-up. */
export function useChannelMessages({ channelId, communityId, enabled = true }) {
  const [messages, setMessages] = useState([]);
  const [pinned, setPinned] = useState([]);
  const [loading, setLoading] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState(null);
  const [status, setStatus] = useState('idle');
  const channelRef = useRef(null);
  const mountedRef = useRef(true);
  // Latest catch-up function, so callers outside the effect can request a refresh.
  const catchUpRef = useRef(() => {});
  const messagesRef = useRef([]);
  messagesRef.current = messages;

  const upsert = useCallback((incoming) => {
    setMessages((prev) => {
      const map = new Map(prev.map((m) => [m.id, m]));
      for (const row of incoming) map.set(row.id, { ...(map.get(row.id) || {}), ...row });
      return [...map.values()].sort((a, b) => a.id - b.id);
    });
  }, []);
  const remove = useCallback((id) => setMessages((prev) => prev.filter((m) => m.id !== id)), []);

  const fetchMessages = useCallback(async ({ before, after } = {}) => {
    const params = new URLSearchParams();
    if (before) params.set('before', before);
    if (after) params.set('after', after);
    params.set('limit', '50');
    const data = await api.get(`/api/community/channels/${channelId}/messages?${params}`);
    return data;
  }, [channelId]);

  // ---- Read receipts ---------------------------------------------------------
  // Each message id is posted at most once per session: the database keeps the
  // first viewed_at anyway (conflict does nothing), so this only saves writes.
  const viewsSentRef = useRef(new Set());
  const recordViews = useCallback(async (rows) => {
    const ids = (rows || [])
      .map((m) => m.id)
      .filter((id) => Number.isInteger(id) && !viewsSentRef.current.has(id));
    if (!ids.length || document.visibilityState !== 'visible') return;
    ids.forEach((id) => viewsSentRef.current.add(id));
    try {
      await api.post('/api/community/messages/views', { messageIds: ids.slice(0, 50) });
    } catch { /* best-effort; receipts are not critical */ }
  }, []);
  useEffect(() => { viewsSentRef.current = new Set(); }, [channelId]);

  // Poll state for already-loaded messages can change (votes, closes) without
  // a new message row, so the periodic catch-up re-reads it per user.
  const refreshPollStates = useCallback(async () => {
    const pollIds = [...new Set(messagesRef.current.filter((m) => m.poll?.id).map((m) => m.poll.id))].slice(0, 25);
    if (!pollIds.length) return;
    try {
      const data = await api.get(`/api/community/polls?ids=${pollIds.join(',')}`);
      const states = Array.isArray(data?.polls) ? data.polls : [];
      if (states.length) upsert(states.map((poll) => ({ id: poll.message_id, poll })));
    } catch { /* best-effort */ }
  }, [upsert]);

  // Initial load + realtime subscription for this channel.
  useEffect(() => {
    mountedRef.current = true;
    if (!enabled || !channelId) { setStatus('idle'); return undefined; }
    let cancelled = false;
    const supabase = createBrowserClient();
    channelRef.current?.removeChannel?.();
    setMessages([]); setPinned([]); setError(null); setStatus('connecting'); setLoading(true);

    const catchUp = async () => {
      const last = messagesRef.current.length ? messagesRef.current[messagesRef.current.length - 1].id : 0;
      const data = await fetchMessages({ after: String(last) });
      if (!cancelled && data.rows.length) upsert(data.rows);
      if (!cancelled) refreshPollStates();
    };
    catchUpRef.current = catchUp;

    (async () => {
      try {
        const [initial, pinnedData] = await Promise.all([fetchMessages(), api.get(`/api/community/channels/${channelId}/pins`)]);
        if (cancelled) return;
        // The API returns newest-first; the UI renders oldest at the top.
        setMessages([...(initial.rows || [])].sort((a, b) => a.id - b.id));
        setPinned(pinnedData.pinned || []);
        setHasMore(Boolean(initial.hasMore));
        recordViews(initial.rows || []);
      } catch (err) {
        if (!cancelled) { setError(err.message); setStatus('error'); }
      } finally {
        if (!cancelled) setLoading(false);
      }
      if (cancelled) return;
      if (realtimeEnabled()) {
        try {
          const channel = supabase.channel(realtimeChannelName(channelId), { config: { broadcast: { self: true } } });
          channel
            .on('broadcast', { event: REALTIME_EVENTS.MESSAGE_NEW }, ({ payload }) => { if (payload?.message) upsert([payload.message]); })
            .on('broadcast', { event: REALTIME_EVENTS.MESSAGE_UPDATED }, ({ payload }) => { if (payload?.message) upsert([payload.message]); })
            .on('broadcast', { event: REALTIME_EVENTS.MESSAGE_DELETED }, ({ payload }) => { if (payload?.id) remove(payload.id); })
            .on('broadcast', { event: REALTIME_EVENTS.MESSAGE_REACTION }, ({ payload }) => { if (payload?.id) upsert([{ id: payload.id, reactions: payload.reactions, my_reactions: payload.my_reactions }]); })
            .on('broadcast', { event: REALTIME_EVENTS.POLL_UPDATED }, ({ payload }) => {
              // Poll updates only apply to messages this client has loaded;
              // otherwise a bare { id, poll } row renders as an authorless ghost.
              if (payload?.id && payload.poll && messagesRef.current.some((m) => m.id === payload.id)) upsert([{ id: payload.id, poll: payload.poll }]);
            })
            .on('broadcast', { event: REALTIME_EVENTS.MESSAGE_PINNED }, ({ payload }) => {
              if (payload?.message) upsert([{ ...payload.message, is_pinned: payload.pinned }]);
              setPinned((prev) => payload.pinned ? [payload.message, ...prev.filter((m) => m.id !== payload.message.id)] : prev.filter((m) => m.id !== payload.message.id));
            })
            .subscribe((state) => {
              if (!mountedRef.current) return;
              if (state === 'SUBSCRIBED') { setStatus('live'); catchUp(); }
              else if (state === 'CHANNEL_ERROR' || state === 'TIMED_OUT' || state === 'CLOSED') setStatus('polling');
            });
          channelRef.current = channel;
        } catch { setStatus('polling'); }
      } else {
        setStatus('polling');
      }
    })();

    const onVisible = () => { if (document.visibilityState === 'visible') catchUp().catch(() => {}); };
    document.addEventListener('visibilitychange', onVisible);
    const timer = setInterval(() => { if (document.visibilityState === 'visible') catchUp().catch(() => {}); }, CLIENT_TIMING.catchUpIntervalMs);

    return () => {
      cancelled = true; mountedRef.current = false;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      channelRef.current?.unsubscribe?.();
      supabase.removeChannel?.(channelRef.current).catch?.(() => {});
      channelRef.current = null;
    };
  }, [channelId, enabled, fetchMessages, upsert, remove, recordViews, refreshPollStates]);

  const loadOlder = useCallback(async () => {
    const first = messagesRef.current[0];
    if (!first || loadingOlder) return;
    setLoadingOlder(true);
    try {
      const data = await fetchMessages({ before: String(first.id) });
      upsert(data.rows || []);
      setHasMore(Boolean(data.hasMore));
      recordViews(data.rows || []);
    } catch (err) { setError(err.message); }
    finally { setLoadingOlder(false); }
  }, [fetchMessages, loadingOlder, upsert, recordViews]);

  const send = useCallback(async (body) => {
    const data = await api.post('/api/community/messages', { channelId, communityId, ...body });
    if (data?.message) {
      upsert([data.message]);
      // The parent's reply_count is maintained by a database trigger; mirror it locally.
      const parentId = data.message.reply_to_id;
      if (parentId) {
        const parent = messagesRef.current.find((m) => m.id === parentId);
        if (parent) upsert([{ id: parentId, reply_count: (parent.reply_count || 0) + 1 }]);
      }
    }
    return data?.message;
  }, [channelId, communityId, upsert]);

  const broadcast = useCallback((event, payload) => {
    const channel = channelRef.current;
    if (channel && status === 'live') channel.send({ type: 'broadcast', event, payload }).catch(() => {});
  }, [status]);

  const markRead = useCallback(async (messageId) => {
    const last = messagesRef.current[messagesRef.current.length - 1];
    const id = messageId ?? last?.id;
    if (!id) return;
    await api.post(`/api/community/channels/${channelId}/read`, { messageId: id }).catch(() => {});
  }, [channelId]);

  return { messages, pinned, loading, loadingOlder, hasMore, error, status, loadOlder, send, broadcast, markRead, recordViews, upsert, remove, setPinned, catchUp: (...args) => catchUpRef.current(...args) };
}

/** Subscribe to a channel just to keep the unread badge fresh (no message rendering). */
export function useUnreadTicker(onChange) {
  useEffect(() => {
    const timer = setInterval(() => { if (document.visibilityState === 'visible') onChange(); }, CLIENT_TIMING.unreadIntervalMs);
    return () => clearInterval(timer);
  }, [onChange]);
}

export function describeError(error) {
  if (error instanceof CommunityError || error instanceof ApiError) return error.message;
  return error?.message || 'Something went wrong. Please try again.';
}
