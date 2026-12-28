"use client";

import { useRef, useState } from "react";
import { FileText, Mic, Paperclip, Send, Square, X } from "lucide-react";
import { formatAttachmentSize, isAllowedCommunityAttachment } from "@/lib/community/attachment-utils.mjs";

export default function CommunityComposer({ roomName, onSend }) {
  const [text, setText] = useState("");
  const [attachments, setAttachments] = useState([]);
  const [recording, setRecording] = useState(false);
  const [error, setError] = useState("");
  const inputRef = useRef(null);
  const recorderRef = useRef(null);
  const chunksRef = useRef([]);

  function addFiles(fileList) {
    setError("");
    const next = [];
    for (const file of Array.from(fileList || [])) {
      if (!isAllowedCommunityAttachment(file)) {
        setError(`${file.name}: unsupported file type or larger than 10 MB.`);
        continue;
      }
      next.push({ id: `${Date.now()}-${Math.random().toString(36).slice(2)}`, file, url: URL.createObjectURL(file), kind: file.type.startsWith("image/") ? "image" : file.type.startsWith("audio/") ? "audio" : "document" });
    }
    setAttachments((current) => [...current, ...next]);
  }

  function removeAttachment(id) {
    setAttachments((current) => {
      const item = current.find((entry) => entry.id === id);
      if (item) URL.revokeObjectURL(item.url);
      return current.filter((entry) => entry.id !== id);
    });
  }

  async function startRecording() {
    setError("");
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
      setError("Voice recording is not supported in this browser.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      chunksRef.current = [];
      recorder.ondataavailable = (event) => { if (event.data.size) chunksRef.current.push(event.data); };
      recorder.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || "audio/webm" });
        stream.getTracks().forEach((track) => track.stop());
        if (blob.size > 10 * 1024 * 1024) {
          setError("Voice note is larger than 10 MB. Record a shorter note.");
        } else if (blob.size) {
          const file = new File([blob], `voice-note-${Date.now()}.webm`, { type: blob.type });
          setAttachments((current) => [...current, { id: `voice-${Date.now()}`, file, url: URL.createObjectURL(blob), kind: "audio" }]);
        }
        setRecording(false);
      };
      recorderRef.current = recorder;
      recorder.start();
      setRecording(true);
    } catch {
      setError("Microphone access was blocked. Allow microphone access and try again.");
    }
  }

  function send(event) {
    event.preventDefault();
    if (!text.trim() && attachments.length === 0) return;
    onSend(text.trim(), attachments.map(({ id, file, url, kind }) => ({ id, name: file.name, size: file.size, type: file.type, url, kind })));
    setText("");
    setAttachments([]);
    setError("");
  }

  return (
    <form onSubmit={send} className="border-t border-slate-100 bg-white p-3 sm:p-5">
      <div className="rounded-2xl border border-slate-200 bg-slate-50 p-2 focus-within:border-blue-300 focus-within:ring-2 focus-within:ring-blue-100">
        {attachments.length > 0 && <div className="mb-2 flex flex-wrap gap-2">{attachments.map((item) => <div key={item.id} className="relative flex items-center gap-2 rounded-xl border border-slate-200 bg-white p-2 pr-8 text-xs">{item.kind === "image" ? <img src={item.url} alt="" className="h-10 w-10 rounded object-cover" /> : item.kind === "audio" ? <Mic size={18} className="text-blue-700" /> : <FileText size={18} className="text-blue-700" />}<span className="max-w-32 truncate">{item.file.name}<small className="block text-[10px] text-slate-400">{formatAttachmentSize(item.file.size)}</small></span><button type="button" onClick={() => removeAttachment(item.id)} className="absolute right-1 top-1 rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600" aria-label={`Remove ${item.file.name}`}><X size={13} /></button></div>)}</div>}
        <textarea value={text} onChange={(event) => setText(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); send(event); } }} rows={2} placeholder={`Write a message to ${roomName}…`} className="w-full resize-none bg-transparent px-2 py-1.5 text-sm outline-none placeholder:text-slate-400" aria-label="Write a message" />
        <div className="flex items-center justify-between px-1">
          <div className="flex items-center gap-1 text-slate-400">
            <input ref={inputRef} type="file" multiple accept="image/*,.pdf,.doc,.docx,.txt,.ppt,.pptx,.xls,.xlsx" className="hidden" onChange={(event) => { addFiles(event.target.files); event.target.value = ""; }} />
            <button type="button" onClick={() => inputRef.current?.click()} className="rounded-lg p-2 hover:bg-white hover:text-blue-700" aria-label="Attach images or documents"><Paperclip size={17} /></button>
            {recording ? <button type="button" onClick={() => recorderRef.current?.stop()} className="flex items-center gap-1 rounded-lg px-2 py-2 text-xs font-semibold text-red-600 hover:bg-red-50" aria-label="Stop voice recording"><Square size={15} /> Stop</button> : <button type="button" onClick={startRecording} className="rounded-lg p-2 hover:bg-white hover:text-blue-700" aria-label="Record voice note"><Mic size={17} /></button>}
            <span className="hidden pl-2 text-[11px] text-slate-400 sm:inline">Enter to send · Shift + Enter for a new line</span>
          </div>
          <button type="submit" disabled={!text.trim() && attachments.length === 0} className="flex items-center gap-2 rounded-xl bg-blue-700 px-4 py-2 text-xs font-bold text-white transition hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-40"><Send size={14} /> Send</button>
        </div>
        {error && <p role="alert" className="mt-2 text-xs text-red-600">{error}</p>}
      </div>
      <p className="mt-2 text-center text-[10px] text-slate-400">Attachments and voice notes are local previews until the new community backend is connected.</p>
    </form>
  );
}
