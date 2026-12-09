'use client';

import { useCallback, useEffect, useState } from 'react';

const SUBJECTS = ['biology', 'chemistry', 'physics', 'mathematics', 'general'];

async function readJson(response) {
  const raw = await response.text();
  try {
    return JSON.parse(raw);
  } catch {
    throw new Error(`Server returned ${response.status}: ${raw.slice(0, 180) || 'empty response'}`);
  }
}

function stageLabel(job) {
  if (!job) return 'Not started';
  if (job.status === 'ready') return 'Video ready';
  if (job.status === 'failed') return 'Generation failed';
  return job.stage_message || job.stage || job.status || 'Queued';
}

/**
 * Production UI adapter for the existing durable Stickman Engine.
 * It deliberately uses the established admin API and worker queue rather
 * than introducing a second job table, renderer, TTS path or storage provider.
 */
export default function StickFigureProductionPanel() {
  const [topic, setTopic] = useState('');
  const [subject, setSubject] = useState('biology');
  const [jobId, setJobId] = useState(null);
  const [job, setJob] = useState(null);
  const [worker, setWorker] = useState(null);
  const [dispatch, setDispatch] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const refresh = useCallback(async (id) => {
    const response = await fetch(`/api/admin/stickman-engine?id=${encodeURIComponent(id)}`, { cache: 'no-store' });
    const data = await readJson(response);
    if (!response.ok) throw new Error(data.error || 'Could not check video progress.');
    setJob(data.job || null);
    setWorker(data.worker || null);
    setDispatch(data.dispatch || null);
    return data.job || null;
  }, []);

  useEffect(() => {
    if (!jobId) return undefined;
    let cancelled = false;
    let timer;
    const poll = async () => {
      try {
        const current = await refresh(jobId);
        if (cancelled) return;
        if (current?.status === 'ready' || current?.status === 'failed') return;
      } catch (err) {
        if (!cancelled) setError(err.message || 'Progress check failed.');
      }
      if (!cancelled) timer = setTimeout(poll, 5000);
    };
    poll();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [jobId, refresh]);

  const createVideo = async (event) => {
    event.preventDefault();
    const cleanTopic = topic.trim();
    if (!cleanTopic) {
      setError('Enter a topic to generate a video.');
      return;
    }
    setBusy(true);
    setError('');
    setNotice('');
    setJob(null);
    try {
      const response = await fetch('/api/admin/stickman-engine', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          useAI: true,
          topic: cleanTopic,
          title: cleanTopic,
          subject,
          autoPublish: false,
        }),
      });
      const data = await readJson(response);
      if (!response.ok) throw new Error(data.error || 'Could not queue the video.');
      setJobId(data.job.id);
      setNotice('Your Stick Figure video has been queued. This page will update automatically.');
    } catch (err) {
      setError(err.message || 'Could not create the video.');
    } finally {
      setBusy(false);
    }
  };

  const retry = async () => {
    if (!job?.id) return;
    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/admin/stickman-engine', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: job.id, action: 'retry' }),
      });
      const data = await readJson(response);
      if (!response.ok) throw new Error(data.error || 'Retry failed.');
      setJob({ ...job, status: data.status, stage: 'queued', stage_message: 'Retry queued' });
      setNotice('The failed job has been queued again.');
    } catch (err) {
      setError(err.message || 'Could not retry the video.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="rounded-3xl border border-blue-200 bg-white p-5 shadow-sm sm:p-6">
      <div className="mb-4">
        <p className="text-xs font-black uppercase tracking-[.2em] text-blue-700">Connected production pipeline</p>
        <h2 className="mt-1 text-xl font-black text-slate-950">Generate a Stick Figure video</h2>
        <p className="mt-1 max-w-3xl text-sm leading-6 text-slate-600">
          Enter a topic. The existing Stickman worker writes and validates the script, creates narration,
          synchronises the timeline, renders the video and saves the finished MP4 to the configured video storage.
        </p>
      </div>

      <form onSubmit={createVideo} className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_180px_auto]">
        <label className="block">
          <span className="mb-1 block text-xs font-bold text-slate-600">Video topic</span>
          <input
            value={topic}
            onChange={(event) => setTopic(event.target.value)}
            maxLength={300}
            placeholder="e.g. How the human heart pumps blood"
            className="w-full rounded-xl border border-slate-300 px-3 py-3 text-sm outline-none focus:border-blue-600"
          />
        </label>
        <label className="block">
          <span className="mb-1 block text-xs font-bold text-slate-600">Subject</span>
          <select value={subject} onChange={(event) => setSubject(event.target.value)} className="w-full rounded-xl border border-slate-300 bg-white px-3 py-3 text-sm">
            {SUBJECTS.map((item) => <option key={item} value={item}>{item[0].toUpperCase() + item.slice(1)}</option>)}
          </select>
        </label>
        <div className="flex items-end">
          <button type="submit" disabled={busy || !topic.trim()} className="w-full rounded-xl bg-blue-700 px-5 py-3 text-sm font-extrabold text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50">
            {busy ? 'Please wait…' : 'Generate video'}
          </button>
        </div>
      </form>

      {error && <p role="alert" className="mt-3 rounded-xl bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
      {notice && <p role="status" className="mt-3 rounded-xl bg-blue-50 p-3 text-sm text-blue-800">{notice}</p>}

      {job && (
        <div className="mt-5 rounded-2xl border border-slate-200 bg-slate-50 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-xs font-bold uppercase tracking-wide text-slate-500">Production status</p>
              <p className="mt-1 font-bold text-slate-900">{stageLabel(job)}</p>
              <p className="mt-1 text-xs text-slate-500">Job {job.id}</p>
            </div>
            <span className={`rounded-full px-3 py-1 text-xs font-bold ${job.status === 'ready' ? 'bg-emerald-100 text-emerald-800' : job.status === 'failed' ? 'bg-rose-100 text-rose-800' : 'bg-amber-100 text-amber-800'}`}>
              {job.status}
            </span>
          </div>
          {job.status !== 'ready' && job.status !== 'failed' && (
            <p className="mt-3 text-xs text-slate-600">
              {worker?.online ? 'A renderer worker is online.' : dispatch?.latest ? 'The job is queued for the configured worker dispatch.' : 'Waiting for the configured renderer worker.'}
              {' '}Progress refreshes automatically.
            </p>
          )}
          {job.status === 'ready' && job.video_url && (
            <div className="mt-4">
              <video controls playsInline preload="metadata" src={job.video_url} className="max-h-[70vh] w-full rounded-xl bg-black" />
              <a href={job.video_url} target="_blank" rel="noreferrer" className="mt-3 inline-flex rounded-lg bg-emerald-700 px-4 py-2 text-sm font-bold text-white">Open finished MP4</a>
            </div>
          )}
          {job.status === 'failed' && (
            <div className="mt-3">
              <p className="text-sm text-rose-700">{job.error_message || 'The worker could not finish this video.'}</p>
              <button type="button" onClick={retry} disabled={busy} className="mt-3 rounded-lg border border-rose-300 px-4 py-2 text-sm font-bold text-rose-700 disabled:opacity-50">Retry generation</button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
