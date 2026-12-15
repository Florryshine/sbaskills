'use client';
import { useState } from 'react';

const field = 'w-full rounded-lg border border-slate-300 p-3';
export default function GenerateVideoPlus() {
  const [form, setForm] = useState({ engine: 'story', topic: '', duration: '60', audience: '', style: '', orientation: '9:16' });
  const [status, setStatus] = useState({ busy: false });
  const bind = (k) => ({ value: form[k], onChange: (e) => setForm({ ...form, [k]: e.target.value }), className: field, 'aria-label': k });
  async function generate() {
    setStatus({ busy: true });
    try {
      const res = await fetch('/api/admin/auto-video', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(form) });
      const data = await res.json();
      setStatus(res.ok ? { ...data, busy: false } : { error: data.error || 'Generation could not be started.', busy: false });
    } catch { setStatus({ error: 'Could not reach the server.', busy: false }); }
  }
  return <section className="mx-auto max-w-xl space-y-3 p-6">
    <h1 className="text-2xl font-black">Generate a video from a topic</h1>
    <select {...bind('engine')}><option value="story">Story Motion 2D</option><option value="stick">Stick Figure 2D</option><option value="zach">Zach 3D (legacy workflow)</option><option value="motion">Motion Graphics</option></select>
    <input {...bind('topic')} placeholder="Topic" />
    <input {...bind('duration')} type="number" min="30" max="180" />
    <input {...bind('audience')} placeholder="Audience (optional)" />
    <input {...bind('style')} placeholder="Style (optional)" />
    <select {...bind('orientation')}><option>9:16</option><option>16:9</option><option>1:1</option></select>
    <button onClick={generate} disabled={status.busy || !form.topic.trim()} className="w-full rounded-lg bg-blue-700 p-3 font-bold text-white disabled:opacity-40">{status.busy ? 'Starting…' : 'Generate'}</button>
    {status.error && <p className="text-rose-700">{status.error}</p>}
    {status.runs && <a className="block text-blue-700 underline" href={status.runs} target="_blank" rel="noreferrer">Job started. Follow it and download the video here.</a>}
  </section>;
}
