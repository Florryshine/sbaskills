'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle, Boxes, CheckCircle2, Clapperboard, Download, Film, Layers,
  Loader2, Play, Plus, RefreshCw, Trash2, Wand2, X,
} from 'lucide-react';
import { MIXED_VISUAL_ENGINES } from '@/lib/mixed-visual-studio/orchestrator.mjs';

const DURATIONS = [
  { value: 40, label: '~40 seconds (4 segments)' },
  { value: 60, label: '~1 minute' },
  { value: 90, label: '~1.5 minutes' },
  { value: 120, label: '~2 minutes' },
];
const VOICES = [
  ['host_a', 'Ezinne (female, Nigerian English)'],
  ['host_b', 'Abeo (male, Nigerian English)'],
];
const ACTIVE_STATUSES = new Set(['queued', 'planning', 'rendering']);

const STAGES = [
  { key: 'queued', label: 'Queued' },
  { key: 'planning', label: 'Plan' },
  { key: 'narrating', label: 'Narration' },
  { key: 'rendering', label: 'Engine renders' },
  { key: 'composing', label: 'Compose' },
  { key: 'mixing', label: 'Mix' },
  { key: 'verifying', label: 'Verify' },
  { key: 'uploading', label: 'Upload' },
  { key: 'done', label: 'Ready' },
];

const ENGINE_COLORS = {
  'stick-figure': 'bg-amber-100 text-amber-800 border-amber-200',
  'zach-3d': 'bg-sky-100 text-sky-800 border-sky-200',
  'story-motion': 'bg-emerald-100 text-emerald-800 border-emerald-200',
  'motion-graphics': 'bg-violet-100 text-violet-800 border-violet-200',
};

function stageIndex(stage) {
  if (!stage) return 0;
  if (stage === 'plan_ready') return 1;
  const idx = STAGES.findIndex((s) => s.key === stage);
  return idx === -1 ? 0 : idx;
}

function formatBytes(bytes) {
  if (!bytes) return '—';
  if (bytes > 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${Math.round(bytes / 1024)} KB`;
}

function formatDuration(seconds) {
  const s = Math.round(seconds || 0);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export default function MixedVisualStudio() {
  const [projects, setProjects] = useState([]);
  const [workers, setWorkers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);
  const [creating, setCreating] = useState(false);
  const [selectedId, setSelectedId] = useState(null);
  const [project, setProject] = useState(null);
  const [jobs, setJobs] = useState([]);
  const pollRef = useRef(null);

  const [topic, setTopic] = useState('');
  const [targetDuration, setTargetDuration] = useState(40);
  const [voiceId, setVoiceId] = useState('host_a');

  const workerOnline = useMemo(() => {
    if (!workers.length) return false;
    const last = Math.max(...workers.map((w) => new Date(w.last_seen_at).getTime()));
    return Date.now() - last < 90_000;
  }, [workers]);

  const loadList = useCallback(async () => {
    try {
      const response = await fetch('/api/admin/mixed-visual-studio', { cache: 'no-store' });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not load projects.');
      setProjects(data.projects || []);
      setWorkers(data.workers || []);
      setError(null);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  const loadProject = useCallback(async (id) => {
    const response = await fetch(`/api/admin/mixed-visual-studio?id=${id}`, { cache: 'no-store' });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Could not load the project.');
    setProject(data.project);
    setJobs(data.jobs || []);
    return data.project;
  }, []);

  useEffect(() => { loadList(); }, [loadList]);

  useEffect(() => {
    const anyActive = projects.some((p) => ACTIVE_STATUSES.has(p.status));
    if (pollRef.current) clearInterval(pollRef.current);
    pollRef.current = setInterval(async () => {
      await loadList();
      if (selectedId) loadProject(selectedId).catch(() => {});
    }, anyActive || selectedId ? 5000 : 20000);
    return () => clearInterval(pollRef.current);
  }, [projects, selectedId, loadList, loadProject]);

  const selectProject = async (id) => {
    setSelectedId(id);
    setProject(null);
    try { await loadProject(id); }
    catch (err) { setError(err.message); }
  };

  const createProject = async () => {
    setCreating(true);
    setError(null);
    try {
      const response = await fetch('/api/admin/mixed-visual-studio', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'create', topic, targetDurationSeconds: targetDuration, voiceId }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not create the project.');
      setTopic('');
      await loadList();
      await selectProject(data.project.id);
      setNotice('Project created — the multi-engine plan is being generated.');
    } catch (err) {
      setError(err.message);
    } finally {
      setCreating(false);
    }
  };

  const enqueue = async (jobType) => {
    setError(null);
    try {
      const response = await fetch('/api/admin/mixed-visual-studio', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'enqueue', projectId: project.id, jobType }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not queue the job.');
      await loadList();
      await loadProject(project.id);
    } catch (err) {
      setError(err.message);
    }
  };

  const deleteProject = async (id) => {
    if (!window.confirm('Delete this project and its jobs?')) return;
    await fetch(`/api/admin/mixed-visual-studio?id=${id}`, { method: 'DELETE' });
    if (selectedId === id) { setSelectedId(null); setProject(null); }
    await loadList();
  };

  const segments = project?.segments || [];

  return (
    <div className="space-y-6">
      <header className="rounded-3xl bg-gradient-to-r from-slate-950 via-indigo-950 to-slate-900 p-6 text-white md:p-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-xs font-black uppercase tracking-[.24em] text-indigo-300">Multi-engine production system</p>
            <h1 className="mt-2 flex items-center gap-3 text-3xl font-black md:text-4xl"><Layers className="h-8 w-8 text-indigo-300" /> Mixed Visual Studio</h1>
            <p className="mt-3 max-w-3xl text-sm leading-6 text-indigo-100">
              One topic, many engines: a Stick Figure 2D opening, a Zach-style 3D demonstration, a Story Motion 2D explanation and a Motion Graphics conclusion — narrated, concatenated and validated into one MP4.
            </p>
          </div>
          <div className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-bold ${workerOnline ? 'border-emerald-400/30 bg-emerald-400/10 text-emerald-200' : 'border-amber-400/30 bg-amber-400/10 text-amber-200'}`}>
            <span className={`h-2 w-2 rounded-full ${workerOnline ? 'bg-emerald-400' : 'bg-amber-400'}`} />
            {workerOnline ? 'Render worker online' : 'No worker seen in the last 90s'}
          </div>
        </div>
        <div className="mt-5 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {Object.values(MIXED_VISUAL_ENGINES).map((engine) => (
            <div key={engine.id} className={`rounded-xl border p-3 ${ENGINE_COLORS[engine.id] || 'border-slate-600 bg-slate-800 text-slate-200'}`}>
              <p className="text-sm font-black">{engine.label}</p>
              <p className="mt-0.5 text-[11px] font-semibold opacity-80">{engine.renderer === 'remotion' ? 'Remotion renderer' : engine.renderer === 'upstream-threejs' ? 'Original Three.js engine' : 'Original Canvas engine'}</p>
              <p className="mt-1 text-[10px] font-bold uppercase tracking-wide">Production adapter connected</p>
            </div>
          ))}
        </div>
      </header>

      {error && (
        <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} className="ml-auto text-red-400 hover:text-red-600"><X className="h-4 w-4" /></button>
        </div>
      )}
      {notice && (
        <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice(null)} className="ml-auto text-emerald-400 hover:text-emerald-600"><X className="h-4 w-4" /></button>
        </div>
      )}

      <section className="rounded-2xl border border-slate-200 bg-white p-5">
        <h2 className="flex items-center gap-2 text-sm font-bold uppercase tracking-wide text-slate-500"><Plus className="h-4 w-4" /> New multi-engine video</h2>
        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <textarea
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            rows={3}
            placeholder='e.g. "Best way to study as a JAMB student"'
            className="w-full rounded-xl border border-slate-300 p-3 text-sm focus:border-brand-blue focus:outline-none"
          />
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-medium text-slate-700">Target length</label>
              <select value={targetDuration} onChange={(e) => setTargetDuration(Number(e.target.value))} className="mt-1 w-full rounded-xl border border-slate-300 p-2.5 text-sm">
                {DURATIONS.map((d) => <option key={d.value} value={d.value}>{d.label}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700">Narration voice</label>
              <select value={voiceId} onChange={(e) => setVoiceId(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 p-2.5 text-sm">
                {VOICES.map(([value, name]) => <option key={value} value={value}>{name}</option>)}
              </select>
            </div>
            <div className="col-span-2">
              <button
                type="button"
                onClick={createProject}
                disabled={creating || topic.trim().length < 3}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-brand-blue px-4 py-3 text-sm font-bold text-white transition hover:bg-brand-blue/90 disabled:opacity-50"
              >
                {creating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wand2 className="h-4 w-4" />}
                {creating ? 'Creating...' : 'Plan the multi-engine sequence'}
              </button>
              <p className="mt-2 text-xs text-slate-400">
                The engine writes the script, splits it into segments, assigns engines (2D open → 3D demo → story explanation → motion-graphics takeaways), narrates each segment, renders with each engine's real renderer and stitches the final MP4.
              </p>
            </div>
          </div>
        </div>
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white">
        <div className="border-b border-slate-100 p-5"><h2 className="text-sm font-bold uppercase tracking-wide text-slate-500">Projects</h2></div>
        {loading ? (
          <div className="flex items-center gap-2 p-6 text-sm text-slate-500"><Loader2 className="h-4 w-4 animate-spin" /> Loading...</div>
        ) : projects.length === 0 ? (
          <div className="p-6 text-sm text-slate-500">No projects yet — create your first multi-engine video above.</div>
        ) : (
          <div className="divide-y divide-slate-100">
            {projects.map((p) => (
              <div key={p.id} className={`p-4 transition ${selectedId === p.id ? 'bg-slate-50' : 'hover:bg-slate-50/60'}`}>
                <div className="flex flex-wrap items-center gap-3">
                  <button type="button" onClick={() => selectProject(p.id)} className="flex min-w-0 flex-1 items-center gap-3 text-left">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white"><Boxes className="h-5 w-5 text-brand-blue" /></span>
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-bold text-slate-900">{p.title}</span>
                      <span className="block text-xs text-slate-500">
                        {(p.plan?.engines || []).join(' → ') || 'plan pending'}
                        {p.duration_seconds ? ` · ${formatDuration(p.duration_seconds)}` : ''}
                      </span>
                    </span>
                  </button>
                  <div className="flex items-center gap-2">
                    <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${
                      p.status === 'ready' ? 'bg-emerald-100 text-emerald-700'
                      : p.status === 'failed' ? 'bg-red-100 text-red-700'
                      : p.status === 'plan_ready' ? 'bg-sky-100 text-sky-700'
                      : 'bg-amber-100 text-amber-700'}`}>{p.status}</span>
                    {p.video_url && (
                      <a href={p.video_url} target="_blank" rel="noreferrer" className="flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100">
                        <Download className="h-3.5 w-3.5" /> MP4 {formatBytes(p.video_size_bytes)}
                      </a>
                    )}
                    <button type="button" onClick={() => deleteProject(p.id)} className="rounded-lg border border-slate-200 p-2 text-slate-400 hover:bg-red-50 hover:text-red-500" aria-label="Delete project"><Trash2 className="h-4 w-4" /></button>
                  </div>
                </div>
                {ACTIVE_STATUSES.has(p.status) && (
                  <div className="mt-3">
                    <div className="flex items-center justify-between text-xs text-slate-500">
                      <span>{p.stage_message || p.stage}{p.total_segments ? ` — segment ${p.current_segment || 0}/${p.total_segments}` : ''}</span>
                      <span>{p.progress}%</span>
                    </div>
                    <div className="mt-1 h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-brand-blue transition-all" style={{ width: `${p.progress}%` }} /></div>
                  </div>
                )}
                {p.status === 'failed' && p.error_message && <p className="mt-2 text-xs text-red-600">{p.error_message}</p>}
              </div>
            ))}
          </div>
        )}
      </section>

      {project && (
        <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="flex items-center gap-2 text-lg font-extrabold text-slate-900"><Layers className="h-5 w-5 text-brand-blue" /> {project.title}</h2>
            <div className="flex flex-wrap gap-2">
              {['plan_ready', 'ready', 'failed'].includes(project.status) && (
                <button type="button" onClick={() => enqueue('plan')} className="flex items-center gap-2 rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-100">
                  <RefreshCw className="h-4 w-4" /> Re-plan
                </button>
              )}
              {project.status === 'plan_ready' && (
                <button type="button" onClick={() => enqueue('render')} className="flex items-center gap-2 rounded-xl bg-brand-blue px-4 py-2.5 text-sm font-bold text-white hover:bg-brand-blue/90">
                  <Clapperboard className="h-4 w-4" /> Produce combined video
                </button>
              )}
              {project.status === 'failed' && (
                <button type="button" onClick={() => enqueue('render')} className="flex items-center gap-2 rounded-xl border border-red-300 px-4 py-2.5 text-sm font-semibold text-red-600 hover:bg-red-50">
                  <RefreshCw className="h-4 w-4" /> Retry
                </button>
              )}
            </div>
          </div>

          {project.status === 'failed' && project.error_message && (
            <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{project.error_message}</div>
          )}

          {segments.length > 0 && (
            <div>
              <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">Engine sequence ({segments.length} segments)</h3>
              <div className="mt-2 grid gap-3 md:grid-cols-2">
                {segments.map((segment, index) => (
                  <div key={segment.id} className={`rounded-xl border p-3 ${ENGINE_COLORS[segment.engine] || 'border-slate-200'}`}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="rounded-full bg-white/70 px-2 py-0.5 text-[11px] font-black text-slate-700">SEGMENT {index + 1}</span>
                      <span className="text-[11px] font-bold">{segment.engineLabel}</span>
                    </div>
                    <p className="mt-2 text-sm font-bold text-slate-900">{segment.title}</p>
                    <p className="mt-1 text-xs leading-5 text-slate-600">{segment.narration}</p>
                    <p className="mt-2 text-[11px] font-semibold opacity-75">~{Math.round(segment.durationSeconds)}s · {segment.engineAdapterId}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {project.video_url && (
            <div>
              <h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500">Combined video</h3>
              <video src={project.video_url} controls className="w-full rounded-xl border border-slate-200 md:max-w-md" />
              <a href={project.video_url} target="_blank" rel="noreferrer" className="mt-2 inline-flex items-center gap-1.5 text-xs font-semibold text-brand-blue hover:underline">
                <Download className="h-3.5 w-3.5" /> Download MP4 ({formatBytes(project.video_size_bytes)})
              </a>
            </div>
          )}

          {jobs.length > 0 && (
            <div className="rounded-xl border border-slate-200 p-4">
              <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">Recent jobs</h3>
              <div className="mt-2 space-y-1.5 text-xs text-slate-600">
                {jobs.slice(0, 5).map((job) => (
                  <div key={job.id} className="flex items-center justify-between gap-2">
                    <span className="font-semibold">{job.job_type}</span>
                    <span className={job.status === 'completed' ? 'text-emerald-600' : job.status === 'failed' ? 'text-red-600' : 'text-amber-600'}>
                      {job.status} · attempt {job.attempt_count}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
