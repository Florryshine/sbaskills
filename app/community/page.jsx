"use client";

import { useMemo, useState } from "react";
import {
  MessageCircle, Search, Plus, Hash, Users, Pin, Send, Paperclip,
  Smile, MoreHorizontal, ChevronDown, Megaphone, BookOpen, ShieldCheck,
  Sparkles, Menu, X, Heart, Reply, Trash2, Pencil, Check, XCircle,
} from "lucide-react";
import { toggleReaction, addReply, togglePinned } from "@/lib/community/message-utils.mjs";

const ROOMS = [
  { id: "general", name: "General Community", subject: "All students", members: "All SBA students", unread: 3, description: "Announcements, study wins and conversations for everyone.", icon: Users },
  { id: "english", name: "English Language", subject: "English", members: "Classroom", unread: 1, description: "Comprehension, lexis, oral English and grammar.", icon: BookOpen },
  { id: "mathematics", name: "Mathematics", subject: "Mathematics", members: "Classroom", unread: 0, description: "Build confidence with every calculation.", icon: Hash },
  { id: "physics", name: "Physics", subject: "Physics", members: "Classroom", unread: 0, description: "Concepts, calculations and exam practice.", icon: Hash },
  { id: "chemistry", name: "Chemistry", subject: "Chemistry", members: "Classroom", unread: 2, description: "Reactions, equations and problem solving.", icon: Hash },
  { id: "biology", name: "Biology", subject: "Biology", members: "Classroom", unread: 0, description: "Understand living systems and master Biology.", icon: Hash },
];

const STARTER_MESSAGES = {
  general: [
    { id: "g1", author: "SBA Team", role: "Moderator", initials: "SBA", time: "Today", text: "Welcome to the Shiney Brain Academy community. This is our shared space to learn, ask questions and celebrate progress.", pinned: true },
    { id: "g2", author: "SBA Team", role: "Announcement", initials: "SBA", time: "Today", text: "Keep conversations respectful and focused on learning. Never share passwords, private contact details or sensitive personal information." },
    { id: "g3", author: "A student", role: "Student", initials: "ST", time: "Today", text: "Which topic are you revising today?" },
  ],
  english: [{ id: "e1", author: "SBA English", role: "Teacher", initials: "EN", time: "Today", text: "What is the difference between a phrase and a clause? Share your understanding below." }],
  mathematics: [{ id: "m1", author: "SBA Mathematics", role: "Teacher", initials: "MA", time: "Today", text: "Welcome to Mathematics. Bring your working, not just your final answer." }],
  physics: [{ id: "p1", author: "SBA Physics", role: "Teacher", initials: "PH", time: "Today", text: "What does the gradient of a displacement-time graph represent?" }],
  chemistry: [{ id: "c1", author: "SBA Chemistry", role: "Teacher", initials: "CH", time: "Today", text: "Let's practise balancing chemical equations. What is your approach?" }],
  biology: [{ id: "b1", author: "SBA Biology", role: "Teacher", initials: "BI", time: "Today", text: "Introduce yourself and tell the class one Biology topic you find challenging." }],
};

export default function CommunityPage() {
  const [activeRoom, setActiveRoom] = useState("general");
  const [messages, setMessages] = useState(STARTER_MESSAGES);
  const [draft, setDraft] = useState("");
  const [search, setSearch] = useState("");
  const [mobileRoomsOpen, setMobileRoomsOpen] = useState(false);
  const [replyTarget, setReplyTarget] = useState(null);
  const [replyDraft, setReplyDraft] = useState("");
  const [editingMessageId, setEditingMessageId] = useState(null);
  const [editDraft, setEditDraft] = useState("");

  const room = ROOMS.find((item) => item.id === activeRoom) || ROOMS[0];
  const visibleRooms = useMemo(
    () => ROOMS.filter((item) => item.name.toLowerCase().includes(search.toLowerCase())),
    [search]
  );

  function updateRoomMessage(messageId, updater) {
    setMessages((current) => ({
      ...current,
      [activeRoom]: (current[activeRoom] || []).map((message) =>
        message.id === messageId ? updater(message) : message
      ),
    }));
  }

  function reactToMessage(messageId, emoji) {
    updateRoomMessage(messageId, (message) => toggleReaction(message, emoji, "current-user"));
  }

  function pinMessage(messageId) {
    updateRoomMessage(messageId, togglePinned);
  }

  function submitReply(event) {
    event.preventDefault();
    const text = replyDraft.trim();
    if (!text || !replyTarget) return;
    updateRoomMessage(replyTarget, (message) => addReply(message, {
      id: `reply-${Date.now()}`,
      author: "You",
      initials: "YO",
      time: "Just now",
      text,
    }));
    setReplyDraft("");
    setReplyTarget(null);
  }

  function saveEdit(event, messageId) {
    event.preventDefault();
    const text = editDraft.trim();
    if (!text) return;
    updateRoomMessage(messageId, (message) => ({ ...message, text, edited: true }));
    setEditingMessageId(null);
    setEditDraft("");
  }

  function deleteMessage(messageId) {
    setMessages((current) => ({
      ...current,
      [activeRoom]: (current[activeRoom] || []).filter((message) => message.id !== messageId),
    }));
  }

  function sendMessage(event) {
    event.preventDefault();
    const text = draft.trim();
    if (!text) return;
    setMessages((current) => ({
      ...current,
      [activeRoom]: [
        ...(current[activeRoom] || []),
        { id: `local-${Date.now()}`, author: "You", role: "Student", initials: "YO", time: "Just now", text },
      ],
    }));
    setDraft("");
  }

  return (
    <main className="min-h-[calc(100vh-72px)] bg-slate-50 text-slate-900">
      <div className="mx-auto max-w-7xl px-3 py-5 sm:px-6 lg:px-8">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="mb-1 flex items-center gap-2 text-sm font-semibold text-blue-700"><Sparkles size={16} /> SHINEY BRAIN ACADEMY</div>
            <h1 className="text-2xl font-black tracking-tight sm:text-3xl">Student Community</h1>
            <p className="mt-1 text-sm text-slate-500">One place to ask, discuss, learn and grow together.</p>
          </div>
          <div className="flex items-center gap-2 rounded-full border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800">
            <ShieldCheck size={15} /> Preview mode · Not connected to chat storage
          </div>
        </div>

        <div className="grid min-h-[690px] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm md:grid-cols-[280px_minmax(0,1fr)]">
          <aside className={`${mobileRoomsOpen ? "block" : "hidden"} border-r border-slate-100 bg-white md:block`}>
            <div className="flex items-center justify-between border-b border-slate-100 px-4 py-4">
              <div className="flex items-center gap-2 font-bold"><MessageCircle className="text-blue-700" size={19} /> Classrooms</div>
              <button className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 md:hidden" onClick={() => setMobileRoomsOpen(false)} aria-label="Close classrooms"><X size={18} /></button>
            </div>
            <div className="p-3">
              <label className="flex items-center gap-2 rounded-xl bg-slate-100 px-3 py-2.5">
                <Search size={16} className="text-slate-400" />
                <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Find a classroom" className="w-full bg-transparent text-sm outline-none placeholder:text-slate-400" />
              </label>
            </div>
            <div className="px-3 pb-3">
              <p className="mb-2 px-2 text-[11px] font-bold uppercase tracking-wider text-slate-400">Your spaces</p>
              <div className="space-y-1">
                {visibleRooms.map((item) => {
                  const Icon = item.icon;
                  const active = activeRoom === item.id;
                  return (
                    <button key={item.id} onClick={() => { setActiveRoom(item.id); setMobileRoomsOpen(false); }} className={`flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left transition ${active ? "bg-blue-50 text-blue-800" : "text-slate-600 hover:bg-slate-50"}`}>
                      <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${active ? "bg-blue-100" : "bg-slate-100"}`}><Icon size={17} /></span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold">{item.name}</span>
                        <span className="block truncate text-xs text-slate-400">{item.members}</span>
                      </span>
                      {item.unread > 0 && <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-blue-700 px-1.5 text-[10px] font-bold text-white">{item.unread}</span>}
                    </button>
                  );
                })}
                {visibleRooms.length === 0 && <p className="px-3 py-5 text-sm text-slate-400">No classrooms match your search.</p>}
              </div>
            </div>
            <div className="mx-4 border-t border-slate-100 py-4">
              <div className="flex items-start gap-2 rounded-xl bg-amber-50 p-3 text-xs leading-relaxed text-amber-900">
                <Megaphone size={16} className="mt-0.5 shrink-0" />
                <span><strong>Community guidelines</strong><br />Be kind, stay on topic and report harmful behaviour to an administrator.</span>
              </div>
            </div>
          </aside>

          <section className="flex min-h-[690px] min-w-0 flex-col">
            <header className="flex items-center justify-between border-b border-slate-100 px-4 py-4 sm:px-6">
              <div className="flex min-w-0 items-center gap-3">
                <button onClick={() => setMobileRoomsOpen(true)} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 md:hidden" aria-label="Open classrooms"><Menu size={19} /></button>
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-700"><room.icon size={19} /></div>
                <div className="min-w-0">
                  <h2 className="truncate font-bold">{room.name}</h2>
                  <p className="truncate text-xs text-slate-400">{room.description}</p>
                </div>
              </div>
              <button className="rounded-lg p-2 text-slate-400 hover:bg-slate-100" aria-label="Room options"><MoreHorizontal size={20} /></button>
            </header>

            <div className="border-b border-blue-100 bg-blue-50/70 px-4 py-3 sm:px-6">
              <div className="flex items-start gap-2 text-xs leading-relaxed text-blue-900">
                <Pin size={15} className="mt-0.5 shrink-0" />
                <span><strong>Welcome to {room.name}.</strong> Keep discussions helpful and respectful. Teacher-led activities and classroom moderation will be enabled when the community backend is connected.</span>
              </div>
            </div>

            <div className="flex-1 space-y-5 overflow-y-auto bg-white px-4 py-5 sm:px-6">
              <div className="text-center"><span className="rounded-full bg-slate-100 px-3 py-1 text-[11px] font-medium text-slate-500">Today · Conversation</span></div>
              {(messages[activeRoom] || []).map((message) => (
                <article key={message.id} className="flex gap-3">
                  <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[11px] font-black ${message.role === "Teacher" || message.role === "Moderator" || message.role === "Announcement" ? "bg-blue-100 text-blue-800" : "bg-amber-100 text-amber-800"}`}>{message.initials}</div>
                  <div className="min-w-0 flex-1">
                    <div className="mb-1 flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-slate-800">{message.author}</span>
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-500">{message.role}</span>
                      <span className="text-[11px] text-slate-400">{message.time}</span>
                      {message.edited && <span className="text-[10px] text-slate-400">edited</span>}
                      {message.pinned && <span className="flex items-center gap-1 text-[10px] font-semibold text-blue-700"><Pin size={11} /> Pinned</span>}
                    </div>
                    {editingMessageId === message.id ? (
                      <form onSubmit={(event) => saveEdit(event, message.id)} className="max-w-3xl rounded-xl border border-blue-200 bg-white p-2">
                        <textarea value={editDraft} onChange={(event) => setEditDraft(event.target.value)} rows={2} className="w-full resize-none p-2 text-sm outline-none" aria-label="Edit message" />
                        <div className="flex justify-end gap-2">
                          <button type="button" onClick={() => setEditingMessageId(null)} className="rounded-lg px-3 py-1.5 text-xs text-slate-500">Cancel</button>
                          <button type="submit" className="rounded-lg bg-blue-700 px-3 py-1.5 text-xs font-semibold text-white">Save edit</button>
                        </div>
                      </form>
                    ) : (
                      <div className="max-w-3xl rounded-2xl rounded-tl-sm bg-slate-50 px-4 py-3 text-sm leading-relaxed text-slate-700">{message.text}</div>
                    )}
                    <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
                      {["👍", "❤️", "😂", "👏"].map((emoji) => {
                        const reaction = (message.reactions || []).find((item) => item.emoji === emoji);
                        const selected = reaction?.userIds?.includes("current-user");
                        return <button key={emoji} type="button" onClick={() => reactToMessage(message.id, emoji)} className={`rounded-full border px-2 py-1 transition ${selected ? "border-blue-200 bg-blue-50 text-blue-800" : "border-slate-200 bg-white hover:border-blue-200"}`} aria-label={`React ${emoji}`}>{emoji}{reaction?.userIds?.length ? ` ${reaction.userIds.length}` : ""}</button>;
                      })}
                      <button type="button" onClick={() => { setReplyTarget(replyTarget === message.id ? null : message.id); setReplyDraft(""); }} className="flex items-center gap-1 rounded-full px-2 py-1 hover:bg-slate-100 hover:text-blue-700"><Reply size={13} /> Reply{message.replies?.length ? ` · ${message.replies.length}` : ""}</button>
                      <button type="button" onClick={() => pinMessage(message.id)} className="flex items-center gap-1 rounded-full px-2 py-1 hover:bg-slate-100 hover:text-blue-700"><Pin size={12} /> {message.pinned ? "Unpin" : "Pin"}</button>
                      {message.author === "You" && <>
                        <button type="button" onClick={() => { setEditingMessageId(message.id); setEditDraft(message.text); }} className="flex items-center gap-1 rounded-full px-2 py-1 hover:bg-slate-100 hover:text-blue-700"><Pencil size={12} /> Edit</button>
                        <button type="button" onClick={() => deleteMessage(message.id)} className="flex items-center gap-1 rounded-full px-2 py-1 hover:bg-red-50 hover:text-red-600"><Trash2 size={12} /> Delete</button>
                      </>}
                    </div>
                    {(message.replies || []).length > 0 && <div className="mt-3 space-y-3 border-l-2 border-blue-100 pl-4">{message.replies.map((reply) => <div key={reply.id} className="flex gap-2"><div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-amber-100 text-[9px] font-bold text-amber-800">{reply.initials}</div><div><div className="flex items-center gap-2"><span className="text-xs font-semibold text-slate-700">{reply.author}</span><span className="text-[10px] text-slate-400">{reply.time}</span></div><p className="mt-1 rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-600">{reply.text}</p></div></div>)}</div>}
                    {replyTarget === message.id && <form onSubmit={submitReply} className="mt-3 flex max-w-2xl gap-2"><input autoFocus value={replyDraft} onChange={(event) => setReplyDraft(event.target.value)} placeholder="Write a reply…" className="min-w-0 flex-1 rounded-xl border border-slate-200 px-3 py-2 text-xs outline-none focus:border-blue-300" /><button type="submit" disabled={!replyDraft.trim()} className="rounded-xl bg-blue-700 px-3 py-2 text-xs font-semibold text-white disabled:opacity-40">Reply</button><button type="button" onClick={() => setReplyTarget(null)} className="rounded-xl px-2 text-slate-400" aria-label="Cancel reply"><XCircle size={17} /></button></form>}
                  </div>
                </article>
              ))}
            </div>

            <form onSubmit={sendMessage} className="border-t border-slate-100 bg-white p-3 sm:p-5">
              <div className="rounded-2xl border border-slate-200 bg-slate-50 p-2 focus-within:border-blue-300 focus-within:ring-2 focus-within:ring-blue-100">
                <textarea value={draft} onChange={(event) => setDraft(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); sendMessage(event); } }} rows={2} placeholder={`Write a message to ${room.name}…`} className="w-full resize-none bg-transparent px-2 py-1.5 text-sm outline-none placeholder:text-slate-400" aria-label="Write a message" />
                <div className="flex items-center justify-between px-1">
                  <div className="flex items-center gap-1 text-slate-400">
                    <button type="button" disabled className="rounded-lg p-2 opacity-40" aria-label="Attach file (coming soon)"><Paperclip size={17} /></button>
                    <button type="button" disabled className="rounded-lg p-2 opacity-40" aria-label="Emoji (coming soon)"><Smile size={17} /></button>
                    <span className="hidden pl-2 text-[11px] text-slate-400 sm:inline">Enter to send · Shift + Enter for a new line</span>
                  </div>
                  <button type="submit" disabled={!draft.trim()} className="flex items-center gap-2 rounded-xl bg-blue-700 px-4 py-2 text-xs font-bold text-white transition hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-40"><Send size={14} /> Send</button>
                </div>
              </div>
              <p className="mt-2 text-center text-[10px] text-slate-400">Community interactions are being built in stages. Shared delivery and saved history will be connected with the new backend.</p>
            </form>
          </section>
        </div>
      </div>
    </main>
  );
}
