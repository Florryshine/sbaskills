'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { api, describeError } from '@/lib/community/client';
import { tokenizeMessageContent } from '@/lib/community/shared';
import { Avatar } from './ui';

/** Lightweight live chat pinned to this session (messages stored with live_session_id). */
export function LiveChat({ session, community }) {
  const [messages, setMessages] = useState([]);
  const [value, setValue] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState(null);
  const listRef = useRef(null);

  const load = useCallback(async () => {
    try {
      const data = await api.get(`/api/community/channels/${session.chat_channel_id}/messages?limit=50`);
      setMessages((data.rows || []).filter((m) => m.live_session_id === session.id));
      setError(null);
    } catch (err) { setError(describeError(err)); }
  }, [session.chat_channel_id, session.id]);
  useEffect(() => {
    if (!session.chat_channel_id) return;
    load();
    const timer = setInterval(() => { if (document.visibilityState === 'visible') load(); }, 8000);
    return () => clearInterval(timer);
  }, [session.chat_channel_id, load]);
  useEffect(() => { listRef.current?.scrollTo({ top: listRef.current.scrollHeight }); }, [messages.length]);

  const send = async (event) => {
    event.preventDefault();
    if (!value.trim() || sending) return;
    setSending(true);
    try {
      const data = await api.post('/api/community/messages', { channelId: session.chat_channel_id, communityId: community.id, content: value.trim(), liveSessionId: session.id });
      setMessages((prev) => (prev.some((m) => m.id === data.message.id) ? prev : [...prev, data.message]));
      setValue('');
    } catch (error_) { toast.error(describeError(error_)); }
    finally { setSending(false); }
  };

  return (
    <section className="flex min-h-[220px] flex-1 flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white" aria-label="Live chat">
      <h3 className="border-b border-slate-100 px-3 py-2 text-xs font-bold uppercase tracking-wide text-slate-500">Live chat</h3>
      {!session.chat_channel_id ? (
        <p className="flex flex-1 items-center justify-center px-3 py-6 text-center text-xs text-slate-400">
          Live chat is not available for this session. Speak with the host using the 🖐 raise-hand button.
        </p>
      ) : (
      <>
      {error && <p className="px-3 py-2 text-xs text-red-600">{error}</p>}
      <div ref={listRef} className="flex-1 space-y-1.5 overflow-y-auto px-3 py-2" role="log" aria-live="polite">
        {messages.length === 0 && !error && <p className="py-6 text-center text-xs text-slate-400">Say hello or ask a question while you listen.</p>}
        {messages.map((message) => (
          <div key={message.id} className="flex gap-2 text-sm">
            <Avatar name={message.author_name} src={message.author_avatar_url} size={22} />
            <p className="min-w-0 flex-1 break-words leading-snug"><b className="mr-1 text-slate-800">{message.author_name}</b>{message.author_role === 'tutor' || message.author_role === 'admin' ? <span className="mr-1 rounded bg-emerald-100 px-1 text-[9px] font-bold uppercase text-emerald-700">{message.author_role}</span> : null}<span className="whitespace-pre-wrap text-slate-700">{renderPlain(message.content)}</span></p>
          </div>
        ))}
      </div>
      <form onSubmit={send} className="flex items-center gap-2 border-t border-slate-100 p-2">
        <input value={value} onChange={(event) => setValue(event.target.value)} maxLength={400} placeholder="Ask a question…" aria-label="Live chat message" className="min-w-0 flex-1 rounded-full border border-slate-300 px-3 py-2 text-sm focus:border-brand-blue focus:outline-none" />
        <button type="submit" disabled={sending || !value.trim()} className="rounded-full bg-brand-blue px-3 py-2 text-sm font-bold text-white disabled:opacity-40">Send</button>
      </form>
      </>
      )}
    </section>
  );
}

function renderPlain(content) {
  return tokenizeMessageContent(content).map((token) => token.value).join('');
}
