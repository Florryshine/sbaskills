'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { toast } from 'sonner';
import { Room, RoomEvent, Track, ConnectionState } from 'livekit-client';
import { RoomContext, RoomAudioRenderer } from '@livekit/components-react';
import { api, describeError } from '@/lib/community/client';
import { CLIENT_TIMING } from '@/lib/community/shared';
import { Avatar, Spinner, EmptyState } from './ui';
import { LiveChat } from './LiveChat';

export function LiveRoom({ session, community, user, isStaff }) {
  const [room, setRoom] = useState(null);
  const [token, setToken] = useState(null);
  const [state, setState] = useState('connecting');
  const [speakers, setSpeakers] = useState([]);
  const [listenerCount, setListenerCount] = useState(0);
  const [micOn, setMicOn] = useState(false);
  const [micError, setMicError] = useState('');
  const [hand, setHand] = useState('none'); // none | waiting | approved | rejected
  const [queue, setQueue] = useState([]);
  const [approved, setApproved] = useState([]);
  const [recording, setRecording] = useState(session.recording_status);
  const [loading, setLoading] = useState(''); // which control is busy
  const roomRef = useRef(null);
  const isHost = isStaff || session.host_id === user?.id;
  const leftRef = useRef(false);
  const [identity, setIdentity] = useState(null);

  const refreshHands = useCallback(async () => {
    if (!isHost) return;
    try {
      const [waiting, approvedList] = await Promise.all([api.get(`/api/community/live/${session.id}/hands?status=waiting`), api.get(`/api/community/live/${session.id}/hands?status=approved`)]);
      setQueue(waiting.hands || []);
      setApproved(approvedList.hands || []);
    } catch { /* best effort */ }
  }, [isHost, session.id]);

  const refreshMyHand = useCallback(async () => {
    if (isHost) return;
    try {
      const data = await api.get(`/api/community/live/${session.id}/hand-status`);
      setHand(data.status || 'none');
      return data.status || 'none';
    } catch { return null; }
  }, [isHost, session.id]);

  // Connect once.
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const data = await api.get(`/api/community/live/${session.id}/token`);
        if (!active) return;
        setToken(data);
        setIdentity(data.identity);
        const instance = new Room({ adaptiveStream: false, dynacast: false, publishDefaults: { audioPreset: 'speech', dtx: true, red: true }, disconnectOnPageLeave: false });
        roomRef.current = instance;
        setRoom(instance);
        instance.on(RoomEvent.ConnectionStateChanged, (next) => { if (next === ConnectionState.Connected) setState('connected'); if (next === ConnectionState.Disconnected) setState('disconnected'); if (next === ConnectionState.Failed) setState('failed'); });
        instance.on(RoomEvent.ParticipantConnected, () => setListenerCount((n) => n + 1));
        instance.on(RoomEvent.ParticipantDisconnected, () => setListenerCount((n) => Math.max(0, n - 1)));
        instance.on(RoomEvent.TrackSubscribed, (track, _pub, participant) => { if (track.kind === Track.Kind.Audio) setSpeakers((prev) => (prev.some((p) => p.sid === participant.sid) ? prev : [...prev, participant])); });
        instance.on(RoomEvent.TrackUnsubscribed, (_track, _pub, participant) => setSpeakers((prev) => prev.filter((p) => p.sid !== participant.sid || participant.trackPublications.size > 0)));
        instance.on(RoomEvent.ParticipantPermissionsChanged, (participant) => {
          if (participant.identity !== instance.localParticipant.identity) return;
          if (participant.permissions?.canPublish) {
            // The host granted the mic; the `hand === 'approved'` effect turns it on.
            setHand((current) => (current === 'approved' ? current : 'approved'));
          } else {
            setMicOn(false);
            setMicError('');
            instance.localParticipant.setMicrophoneEnabled(false).catch(() => {});
          }
        });
        instance.on(RoomEvent.Disconnected, (reason) => { if (reason !== 'CLIENT_INITIATED' && !leftRef.current) setState('reconnecting'); });
        await instance.connect(data.url, data.token);
        if (!active) { await instance.disconnect(); return; }
        // Listeners never auto-broadcast; hosts start muted too and unmute deliberately.
        await instance.localParticipant.setMicrophoneEnabled(false);
        setListenerCount(instance.remoteParticipants.size);
        if (!isHost) {
          await api.post(`/api/community/live/${session.id}/heartbeat`, { identity: data.identity }).catch(() => {});
          const status = await refreshMyHand();
          if (status === 'approved') {
            await api.post(`/api/community/live/${session.id}/hands/sync`).catch(() => {});
            await instance.localParticipant.setMicrophoneEnabled(true).catch(() => {});
          }
        }
        refreshHands();
      } catch (error) {
        if (active) { setState('error'); toast.error(describeError(error)); }
      }
    })();
    return () => {
      active = false;
      leftRef.current = true;
      const instance = roomRef.current;
      if (instance) {
        api.post(`/api/community/live/${session.id}/leave`).catch(() => {});
        instance.disconnect().catch(() => {});
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.id]);

  // Heartbeat + hand polling while in the room.
  useEffect(() => {
    if (state !== 'connected') return undefined;
    const heartbeat = setInterval(() => { api.post(`/api/community/live/${session.id}/heartbeat`, { identity }).catch(() => {}); }, CLIENT_TIMING.liveHeartbeatMs);
    const poll = setInterval(() => { if (document.visibilityState === 'visible') { refreshHands(); refreshMyHand(); } }, CLIENT_TIMING.liveHandsPollMs);
    return () => { clearInterval(heartbeat); clearInterval(poll); };
  }, [state, session.id, refreshHands, refreshMyHand]);

  // Approved speaker: re-apply the LiveKit permission and turn the microphone on.
  // Turning it on can fail (no microphone, or the browser blocked access) — the
  // UI must say which, instead of looking like the hand was never approved.
  useEffect(() => {
    if (isHost || !room) return undefined;
    if (hand !== 'approved') {
      setMicOn(false);
      setMicError('');
      return undefined;
    }
    api.post(`/api/community/live/${session.id}/hands/sync`).catch(() => {});
    room.localParticipant.setMicrophoneEnabled(true)
      .then(() => { setMicOn(true); setMicError(''); })
      .catch((error) => { setMicOn(false); setMicError(describeMicError(error)); });
    return undefined;
  }, [hand, room, isHost, session.id]);

  const toggleMic = useCallback(async () => {
    if (!room) return;
    if (isHost || hand === 'approved') {
      try { await room.localParticipant.setMicrophoneEnabled(!micOn); setMicOn(!micOn); setMicError(''); }
      catch (error) { const message = describeMicError(error); setMicError(message); toast.error(message); }
      return;
    }
    if (hand === 'waiting') { await api.post(`/api/community/live/${session.id}/hand`, { raised: false }).catch(() => {}); setHand('none'); return; }
    try { await api.post(`/api/community/live/${session.id}/hand`, { raised: true }); setHand('waiting'); toast.message('Your hand is raised. The host will call on you.'); }
    catch (error) { toast.error(describeError(error)); }
  }, [room, isHost, hand, micOn, session.id]);

  const decide = async (userId, approve) => {
    setLoading(userId);
    try { await api.post(`/api/community/live/${session.id}/hands/decide`, { userId, approve }); await refreshHands(); }
    catch (error) { toast.error(describeError(error)); }
    finally { setLoading(''); }
  };
  const revoke = async (userId) => {
    try { await api.post(`/api/community/live/${session.id}/speakers/revoke`, { userId }); await refreshHands(); } catch (error) { toast.error(describeError(error)); }
  };
  const toggleRecording = async () => {
    setLoading('rec');
    try { const data = await api.post(`/api/community/live/${session.id}/recording`, { action: recording === 'recording' ? 'stop' : 'start' }); setRecording(data.recording_status); }
    catch (error) { toast.error(describeError(error)); }
    finally { setLoading(''); }
  };
  const endSession = async () => {
    if (!window.confirm('End this live session for everyone?')) return;
    try { await api.post(`/api/community/live/manage/${session.id}/status`, { status: 'ended' }); room?.disconnect(); window.location.href = `/community/${community.slug}`; }
    catch (error) { toast.error(describeError(error)); }
  };

  const listeners = Math.max(listenerCount, session.peak_listeners || 0);

  return (
    <RoomContext.Provider value={room}>
      {/* The room is created after the join token is fetched; the renderer needs a live Room. */}
      {room && <RoomAudioRenderer />}
      <div className="flex h-[calc(100dvh-4rem)] flex-col bg-slate-50">
        <header className="flex items-center gap-3 border-b border-slate-200 bg-white px-3 py-2">
          <Link href={`/community/${community.slug}`} className="rounded-full px-2 py-1.5 text-sm font-semibold text-slate-600 hover:bg-slate-100">←</Link>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-extrabold text-brand-dark">{session.title}</p>
            <p className="text-xs text-slate-500">{session.host_name} · <span className={state === 'connected' ? 'text-red-600' : 'text-slate-500'}>{state === 'connected' ? '● Live' : state === 'connecting' ? 'Connecting…' : state}</span> · {listeners} listening</p>
          </div>
          {recording === 'recording' && <span className="flex items-center gap-1 rounded-full bg-red-50 px-2 py-1 text-[11px] font-bold text-red-700"><span className="h-2 w-2 animate-pulse rounded-full bg-red-600" aria-hidden="true" /> REC</span>}
        </header>

        <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-3 overflow-y-auto p-3 sm:p-4 lg:flex-row">
          <section className="flex flex-1 flex-col gap-3" aria-label="Speakers">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <SpeakerTile name={session.host_name || 'Host'} subtitle="Host · Tutor" live={state === 'connected'} speaking={micOn && isHost} self={isHost} />
              {speakers.filter((p) => p.identity !== room?.localParticipant?.identity).map((participant) => (
                <SpeakerTile key={participant.sid} name={participant.name || participant.identity} subtitle={participant.metadata ? 'Speaker' : 'Speaker · student'} live speaking />
              ))}
              {speakers.length === 0 && !isHost && hand !== 'approved' && <div className="col-span-2 rounded-2xl border border-dashed border-slate-300 bg-white p-4 text-center text-xs text-slate-500 sm:col-span-2">You are listening. Raise your hand if you want to speak.</div>}
            </div>
            <LiveChat session={session} community={community} />
          </section>

          <aside className="w-full shrink-0 rounded-2xl border border-slate-200 bg-white p-3 lg:w-[340px]" aria-label="Live room controls">
            {isHost ? (
              <div className="space-y-3">
                <div>
                  <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">Raised hands ({queue.length})</h3>
                  {queue.length === 0 ? <p className="mt-1 text-xs text-slate-400">No hands raised.</p> : (
                    <ul className="mt-2 space-y-1.5">
                      {queue.map((item) => (
                        <li key={item.user_id} className="flex items-center gap-2 rounded-xl bg-slate-50 px-2.5 py-1.5 text-sm">
                          <span className="min-w-0 flex-1 truncate font-semibold text-slate-800">{item.user_name}</span>
                          <button type="button" disabled={Boolean(loading)} onClick={() => decide(item.user_id, true)} className="rounded-full bg-brand-blue px-2.5 py-1 text-[11px] font-bold text-white disabled:opacity-50">Allow</button>
                          <button type="button" disabled={Boolean(loading)} onClick={() => decide(item.user_id, false)} className="rounded-full bg-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-700 disabled:opacity-50">Decline</button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                <div>
                  <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">Speakers ({approved.length})</h3>
                  {approved.length === 0 ? <p className="mt-1 text-xs text-slate-400">No student speakers yet.</p> : (
                    <ul className="mt-2 space-y-1.5">
                      {approved.map((item) => (
                        <li key={item.user_id} className="flex items-center gap-2 rounded-xl bg-slate-50 px-2.5 py-1.5 text-sm">
                          <span className="min-w-0 flex-1 truncate font-semibold text-slate-800">{item.user_name}</span>
                          <button type="button" onClick={() => revoke(item.user_id)} className="rounded-full bg-red-50 px-2.5 py-1 text-[11px] font-bold text-red-700">Mute</button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                <div className="space-y-2 border-t border-slate-100 pt-3">
                  <button type="button" onClick={toggleMic} aria-pressed={micOn} className={`flex w-full items-center justify-center gap-2 rounded-full px-4 py-3 text-sm font-bold ${micOn ? 'bg-brand-blue text-white' : 'bg-slate-800 text-white'}`}>{micOn ? '🎙️ Microphone on' : '🔇 Microphone off'}</button>
                  <button type="button" disabled={!token?.recordingAvailable || Boolean(loading)} onClick={toggleRecording} className="w-full rounded-full border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">{recording === 'recording' ? '⏹ Stop recording' : '⏺ Start recording'}</button>
                  {!token?.recordingAvailable && <p className="text-center text-[11px] text-slate-400">Recording needs the LiveKit Egress service (see deployment guide).</p>}
                  <button type="button" onClick={endSession} className="w-full rounded-full bg-red-600 px-4 py-2.5 text-sm font-bold text-white">End session</button>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <p className="text-center text-sm text-slate-600">{hand === 'approved' ? 'The host approved your hand.' : 'You joined as a <b>listener</b>. Your microphone is off.'}</p>
                <button type="button" onClick={toggleMic} aria-pressed={micOn}
                  className={`flex w-full items-center justify-center gap-2 rounded-full px-4 py-4 text-base font-extrabold shadow-sm ${hand === 'waiting' ? 'bg-amber-400 text-brand-dark' : micOn ? 'bg-brand-blue text-white' : hand === 'approved' ? 'bg-brand-blue text-white' : 'bg-brand-yellow text-brand-dark'}`}>
                  {micOn ? '🎙️ Speaking — tap to mute' : hand === 'waiting' ? '✋ Hand raised — tap to lower' : hand === 'approved' ? '🎙️ Tap to speak' : '✋ Raise hand'}
                </button>
                <p className="text-center text-xs text-slate-500" aria-live="polite">
                  {hand === 'waiting' ? 'Waiting for the host to call on you…'
                    : hand === 'rejected' ? 'The host declined this time. You can raise your hand again.'
                    : micOn ? 'You are live. Be clear and respectful.'
                    : hand === 'approved' ? (micError || 'You are approved to speak. Tap to turn on your microphone.')
                    : 'The host will unmute you when it is your turn.'}
                </p>
              </div>
            )}
          </aside>
        </div>
      </div>
    </RoomContext.Provider>
  );
}

export function describeMicError(error) {
  const name = String(error?.name || '');
  if (name === 'NotAllowedError' || name === 'SecurityError' || name === 'PermissionDeniedError') return 'Microphone access is blocked. Allow the microphone for this site in your browser settings, then tap to speak.';
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') return 'No microphone was found on this device.';
  return describeError(error);
}

function SpeakerTile({ name, subtitle, speaking, self }) {
  return (
    <div className={`flex items-center gap-3 rounded-2xl border bg-white p-3 ${speaking ? 'border-green-400 shadow-sm' : 'border-slate-200'}`}>
      <Avatar name={name} size={40} />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-bold text-slate-800">{name}{self ? ' (you)' : ''}</p>
        <p className="truncate text-xs text-slate-500">{subtitle}</p>
      </div>
      {speaking ? <span className="flex items-end gap-0.5" aria-label="Speaking"><span className="h-2 w-1 animate-pulse rounded bg-green-500" /><span className="h-3 w-1 animate-pulse rounded bg-green-500" /><span className="h-2 w-1 animate-pulse rounded bg-green-500" /></span> : <span className="h-2 w-2 rounded-full bg-slate-300" aria-hidden="true" />}
    </div>
  );
}
