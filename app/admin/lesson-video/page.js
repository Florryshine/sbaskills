'use client';
// app/admin/lesson-video/page.js
// Lesson Video Engine admin studio: one topic in, one finished educational
// video out. Stage stepper is driven strictly by the worker-written
// `stage` column (the whiteboard contract: the UI never advances stages).

import { useCallback, useEffect, useRef, useState } from 'react';

const STAGES = ['queued', 'researching', 'planning', 'narrating', 'timeline', 'rendering', 'uploading', 'ready'];
const STAGE_LABELS = {
  queued: 'Queued', researching: 'Researching topic', planning: 'Planning scenes',
  narrating: 'Narrating (TTS)', timeline: 'Building timeline', rendering: 'Rendering video',
  uploading: 'Uploading', ready: 'Ready', failed: 'Failed',
};
const SUBJECTS = ['biology', 'chemistry', 'physics', 'mathematics', 'technology', 'history', 'geography', 'economics', 'science', 'general knowledge'];

export default function LessonVideoPage() {
  const [topic, setTopic] = useState('');
  const [subject, setSubject] = useState('biology');
  const [durationSeconds, setDurationSeconds] = useState(120);
  const [aspect, setAspect] = useState('16:9');
  const [audience, setAudience] = useState('secondary school students');
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState(null);
  const [jobs, setJobs] = useState([]);
  const [workerOnline, setWorkerOnline] = useState(false);
  const [selected, setSelected] = useState(null);
  const timerRef = useRef(null);

  const loadJobs = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/lesson-video', { cache: 'no-store' });
      const data = await res.json().catch(() => ({}));
      if (Array.isArray(data.jobs)) setJobs(data.jobs);
      setWorkerOnline(Boolean(data.workerOnline));
    } catch {}
  }, []);

  const loadJob = useCallback(async (id) => {
    try {
      const res = await fetch(`/api/admin/lesson-video?id=${encodeURIComponent(id)}`, { cache: 'no-store' });
      const data = await res.json().catch(() => ({}));
      if (data.job) setSelected(data.job);
    } catch {}
  }, []);

  useEffect(() => {
    loadJobs();
    timerRef.current = setInterval(loadJobs, 5000);
    return () => clearInterval(timerRef.current);
  }, [loadJobs]);

  const activeJob = jobs.find((j) => j.id === selected?.id) || selected;

  useEffect(() => {
    if (selected && activeJob && activeJob.id === selected.id && activeJob.status !== selected.status) {
      setSelected(activeJob);
    }
  }, [jobs]); // eslint-disable-line react-hooks/exhaustive-deps

  const submit = async (e) => {
    e.preventDefault();
    if (!topic.trim()) { setMessage({ error: 'Enter a topic first.' }); return; }
    setSubmitting(true);
    setMessage(null);
    try {
      const res = await fetch('/api/admin/lesson-video', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ topic, subject, durationSeconds, aspect, audience }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setMessage({ ok: `Job queued (${data.jobId}). The worker researches, writes, narrates and renders — this takes several minutes.` });
      loadJobs();
    } catch (err) {
      setMessage({ error: err.message });
    } finally {
      setSubmitting(false);
    }
  };

  const retry = async (id) => {
    await fetch('/api/admin/lesson-video', {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, action: 'retry' }),
    });
    loadJobs();
    loadJob(id);
  };

  const stageIndex = (stage) => STAGES.indexOf(stage);

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-bold">Lesson Video Engine</h1>
        <p className="text-sm text-gray-500">
          Topic in → researched script, narrated scenes, animated visuals, rendered MP4 out.
        </p>
        <p className={`text-xs font-semibold ${workerOnline ? 'text-green-600' : 'text-amber-600'}`}>
          {workerOnline ? '● Worker online' : '○ Worker offline — start local-video-renderer/lesson-video-worker.js (or set LESSON_VIDEO_RUN_ONCE=1)'}
        </p>
      </header>

      <form onSubmit={submit} className="grid gap-4 p-5 border rounded-xl bg-white shadow-sm md:grid-cols-2">
        <label className="md:col-span-2 text-sm font-medium space-y-1">
          <span>Topic</span>
          <input
            className="w-full border rounded-lg px-3 py-2 text-sm"
            placeholder="e.g. How does the human heart pump blood?"
            value={topic} onChange={(e) => setTopic(e.target.value)} maxLength={200}
          />
        </label>
        <label className="text-sm font-medium space-y-1">
          <span>Subject</span>
          <select className="w-full border rounded-lg px-3 py-2 text-sm" value={subject} onChange={(e) => setSubject(e.target.value)}>
            {SUBJECTS.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </label>
        <label className="text-sm font-medium space-y-1">
          <span>Aspect</span>
          <select className="w-full border rounded-lg px-3 py-2 text-sm" value={aspect} onChange={(e) => setAspect(e.target.value)}>
            <option value="16:9">16:9 landscape</option>
            <option value="9:16">9:16 vertical</option>
            <option value="1:1">1:1 square</option>
          </select>
        </label>
        <label className="text-sm font-medium space-y-1">
          <span>Target duration: {durationSeconds}s</span>
          <input type="range" min={30} max={600} step={30} className="w-full" value={durationSeconds}
            onChange={(e) => setDurationSeconds(Number(e.target.value))} />
        </label>
        <label className="text-sm font-medium space-y-1">
          <span>Audience</span>
          <input className="w-full border rounded-lg px-3 py-2 text-sm" value={audience} onChange={(e) => setAudience(e.target.value)} />
        </label>
        <div className="md:col-span-2 flex items-center gap-3">
          <button type="submit" disabled={submitting}
            className="bg-blue-600 text-white text-sm font-semibold px-5 py-2 rounded-lg disabled:opacity-50">
            {submitting ? 'Queuing…' : 'Generate lesson video'}
          </button>
          {message?.ok && <span className="text-sm text-green-700">{message.ok}</span>}
          {message?.error && <span className="text-sm text-red-700">{message.error}</span>}
        </div>
      </form>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">Jobs</h2>
        <div className="divide-y border rounded-xl bg-white">
          {jobs.length === 0 && <p className="p-4 text-sm text-gray-500">No jobs yet — enter a topic above.</p>}
          {jobs.map((job) => (
            <button key={job.id} onClick={() => loadJob(job.id)}
              className="w-full text-left p-4 hover:bg-gray-50 flex items-center justify-between gap-4">
              <div className="min-w-0">
                <div className="font-medium truncate">{job.topic}</div>
                <div className="text-xs text-gray-500">{job.subject} · {job.aspect} · {new Date(job.created_at).toLocaleString()}</div>
              </div>
              <div className="text-xs flex items-center gap-2 shrink-0">
                <StageChip stage={job.stage} status={job.status} />
              </div>
            </button>
          ))}
        </div>
      </section>

      {activeJob && (
        <section className="p-5 border rounded-xl bg-white space-y-4">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 className="text-lg font-semibold">{activeJob.topic}</h2>
              <p className="text-xs text-gray-500">{activeJob.id}</p>
            </div>
            {(activeJob.status === 'failed') && (
              <button onClick={() => retry(activeJob.id)} className="text-sm bg-amber-100 text-amber-800 px-3 py-1.5 rounded-lg font-semibold">
                Retry job
              </button>
            )}
          </div>

          <ol className="flex flex-wrap gap-2">
            {STAGES.map((stage) => {
              const current = stageIndex(activeJob.stage);
              const idx = stageIndex(stage);
              const done = current > idx || activeJob.status === 'ready';
              const activeNow = current === idx && activeJob.status !== 'ready' && activeJob.status !== 'failed';
              return (
                <li key={stage} className={`text-xs px-3 py-1.5 rounded-full border font-semibold
                  ${done ? 'bg-green-100 text-green-800 border-green-200' : activeNow ? 'bg-blue-100 text-blue-800 border-blue-200 animate-pulse' : 'bg-gray-50 text-gray-400 border-gray-200'}`}>
                  {done ? '✓ ' : ''}{STAGE_LABELS[stage]}
                </li>
              );
            })}
          </ol>
          {activeJob.error_message && <p className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg p-3">{activeJob.error_message}</p>}

          {activeJob.video_url && (
            <div className="space-y-2">
              <video controls src={activeJob.video_url} className="w-full rounded-lg bg-black" />
              <a href={activeJob.video_url} target="_blank" rel="noreferrer"
                className="inline-block text-sm font-semibold text-blue-700 underline">Open / download MP4</a>
            </div>
          )}

          {activeJob.project && (
            <details className="text-sm">
              <summary className="cursor-pointer font-medium">Scene plan ({activeJob.project.scenes?.length || 0} scenes)</summary>
              <ol className="mt-2 space-y-1 list-decimal list-inside text-xs text-gray-700">
                {(activeJob.project.scenes || []).map((s) => (
                  <li key={s.id}><strong>{s.type}</strong> — {String(s.narration || '').slice(0, 120)}</li>
                ))}
              </ol>
            </details>
          )}
        </section>
      )}
    </div>
  );
}

function StageChip({ stage, status }) {
  const label = STAGE_LABELS[stage] || stage || status;
  const tone = status === 'ready' ? 'bg-green-100 text-green-800'
    : status === 'failed' ? 'bg-red-100 text-red-800'
    : stage === 'queued' ? 'bg-gray-100 text-gray-600'
    : 'bg-blue-100 text-blue-800';
  return <span className={`px-2.5 py-1 rounded-full font-semibold ${tone}`}>{label}</span>;
}
