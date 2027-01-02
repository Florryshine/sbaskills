'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Player } from '@remotion/player';
import {
  AlertCircle, CheckCircle2, Clapperboard, Download, Film, Loader2, Pause, Play,
  Plus, RefreshCw, Sparkles, Trash2, Wand2, X,
} from 'lucide-react';
import { TextAnimationsVideo, TEXT_ANIMATION_PRESETS, ANIMATION_MODES } from '@/remotion/text-animations/TextAnimationsVideo';

const ORIENTATIONS = ['9:16', '16:9', '1:1'];
const DURATIONS = [
  { value: 15, label: '15 seconds' }, { value: 30, label: '30 seconds' }, { value: 60, label: '1 minute' },
  { value: 90, label: '1.5 minutes' }, { value: 180, label: '3 minutes' }, { value: 300, label: '5 minutes' },
];
const VOICES = [
  ['host_a', 'Ezinne (female, Nigerian English)'],
  ['host_b', 'Abeo (male, Nigerian English)'],
  ['host_c', 'Guy (male, US)'],
  ['host_d', 'Jenny (female, US)'],
];
const ACTIVE_STATUSES = new Set(['queued', 'planning', 'rendering']);

const STAGES = [
  { key: 'queued', label: 'Queued' },
  { key: 'planning', label: 'Storyboard' },
  { key: 'narrating', label: 'Narration' },
  { key: 'audio', label: 'Music & SFX' },
  { key: 'rendering', label: 'Render' },
  { key: 'uploading', label: 'Upload' },
  { key: 'done', label: 'Ready' },
];

function stageIndex(stage) {
  if (!stage) return 0;
  if (stage === 'plan_ready') return STAGES.length - 1;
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

export default function TextAnimationsPage() {
  const [projects, setProjects] = useState([]);
  const [workers, setWorkers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);
  const [creating, setCreating] = useState(false);
  const [selectedId, setSelectedId] = useState(null);
  const [project, setProject] = useState(null);
  const [jobs, setJobs] = useState([]);
  const [previewPlaying, setPreviewPlaying] = useState(true);
  const pollRef = useRef(null);

  // create form
  const [inputMode, setInputMode] = useState('topic');
  const [inputText, setInputText] = useState('');
  const [script, setScript] = useState('');
  const [preset, setPreset] = useState('impact');
  const [animation, setAnimation] = useState('auto');
  const [orientation, setOrientation] = useState('9:16');
  const [voiceId, setVoiceId] = useState('host_a');
  const [targetDuration, setTargetDuration] = useState(30);
  const [subtitles, setSubtitles] = useState(true);

  const workerOnline = useMemo(() => {
    if (!workers.length) return false;
    const last = Math.max(...workers.map((w) => new Date(w.last_seen_at).getTime()));
    return Date.now() - last < 90_000;
  }, [workers]);

  const loadList = useCallback(async () => {
    try {
      const response = await fetch('/api/admin/text-animations', { cache: 'no-store' });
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
    const response = await fetch(`/api/admin/text-animations?id=${id}`, { cache: 'no-store' });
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
      const response = await fetch('/api/admin/text-animations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'create',
          inputMode,
          text: inputMode === 'script' ? undefined : inputText,
          script: inputMode === 'script' ? script : undefined,
          targetDurationSeconds: inputMode === 'script' ? null : targetDuration,
          preset, animation, orientation, voiceId, subtitles,
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not create the project.');
      setInputText('');
      setScript('');
      await loadList();
      await selectProject(data.project.id);
      setNotice('Project created — the storyboard is being planned.');
    } catch (err) {
      setError(err.message);
    } finally {
      setCreating(false);
    }
  };

  const enqueue = async (jobType) => {
    setError(null);
    try {
      const response = await fetch('/api/admin/text-animations', {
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
    await fetch(`/api/admin/text-animations?id=${id}`, { method: 'DELETE' });
    if (selectedId === id) { setSelectedId(null); setProject(null); }
    await loadList();
  };

  // Live preview mirrors the production composition exactly.
  const previewScenes = project?.scenes?.length ? project.scenes : [];
  const previewFrames = useMemo(() => {
    if (!previewScenes.length) return 90;
    return Math.max(60, Math.ceil((previewScenes.reduce((a, s) => a + (Number(s.durationSeconds) || 2.5), 0) + 0.5) * 30));
  }, [previewScenes]);
  const previewDimensions = project
    ? (project.orientation === '16:9' ? { width: 1920, height: 1080 }
      : project.orientation === '1:1' ? { width: 1080, height: 1080 }
      : { width: 1080, height: 1920 })
    : { width: 1080, height: 1920 };

  const stageOf = (p) => {
    if (p.status === 'plan_ready' || p.status === 'ready') return STAGES.length - 1;
    if (p.status === 'failed') return -1;
    return stageIndex(p.stage);
  };

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-3 text-2xl font-extrabold text-slate-900">
            <Sparkles className="h-7 w-7 text-brand-blue" />
            Text Animations
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Kinetic typography video engine — a topic, message or script becomes a narrated, captioned MP4.
          </p>
        </div>
        <div className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-semibold ${workerOnline ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-amber-200 bg-amber-50 text-amber-700'}`}>
          <span className={`h-2 w-2 rounded-full ${workerOnline ? 'bg-emerald-500' : 'bg-amber-500'}`} />
          {workerOnline ? 'Render worker online' : 'No worker seen in the last 90s'}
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
        <h2 className="flex items-center gap-2 text-sm font-bold uppercase tracking-wide text-slate-500">
          <Plus className="h-4 w-4" /> New video
        </h2>
        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <div className="space-y-3">
            <div>
              <label className="block text-sm font-medium text-slate-700">Input</label>
              <select value={inputMode} onChange={(e) => setInputMode(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 p-2.5 text-sm">
                <option value="topic">Topic — the engine writes the script</option>
                <option value="message">Message — a motivational core message</option>
                <option value="script">Script — supply the narration yourself</option>
              </select>
            </div>
            {inputMode === 'script' ? (
              <textarea
                value={script}
                onChange={(e) => setScript(e.target.value)}
                rows={7}
                placeholder={'Paste the narration script. One short sentence per screen beat works best.'}
                className="w-full rounded-xl border border-slate-300 p-3 text-sm focus:border-brand-blue focus:outline-none"
              />
            ) : (
              <textarea
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                rows={4}
                placeholder={inputMode === 'message'
                  ? 'e.g. Discipline beats motivation every single time.'
                  : 'e.g. How to study effectively for JAMB 2027'}
                className="w-full rounded-xl border border-slate-300 p-3 text-sm focus:border-brand-blue focus:outline-none"
              />
            )}
            <p className="text-xs text-slate-400">
              The planner writes the objective, audience, script and a scene-by-scene kinetic storyboard, then narrates and renders it. No manual scene entry needed.
            </p>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-medium text-slate-700">Visual preset</label>
              <select value={preset} onChange={(e) => setPreset(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 p-2.5 text-sm">
                {TEXT_ANIMATION_PRESETS.map((p) => <option key={p.id} value={p.id}>{p.name} — {p.tag}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700">Word animation</label>
              <select value={animation} onChange={(e) => setAnimation(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 p-2.5 text-sm">
                {ANIMATION_MODES.map((mode) => <option key={mode} value={mode}>{mode === 'auto' ? 'Auto (varied per scene)' : mode}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700">Format</label>
              <select value={orientation} onChange={(e) => setOrientation(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 p-2.5 text-sm">
                {ORIENTATIONS.map((o) => <option key={o} value={o}>{o}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700">Narration voice</label>
              <select value={voiceId} onChange={(e) => setVoiceId(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 p-2.5 text-sm">
                {VOICES.map(([value, name]) => <option key={value} value={value}>{name}</option>)}
              </select>
            </div>
            {inputMode !== 'script' && (
              <div>
                <label className="block text-sm font-medium text-slate-700">Target length</label>
                <select value={targetDuration} onChange={(e) => setTargetDuration(Number(e.target.value))} className="mt-1 w-full rounded-xl border border-slate-300 p-2.5 text-sm">
                  {DURATIONS.map((d) => <option key={d.value} value={d.value}>{d.label}</option>)}
                </select>
              </div>
            )}
            <div className="flex items-end pb-2">
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={subtitles} onChange={(e) => setSubtitles(e.target.checked)} /> Word captions</label>
            </div>
            <div className="col-span-2">
              <button
                type="button"
                onClick={createProject}
                disabled={creating || (inputMode === 'script' ? script.trim().length < 20 : inputText.trim().length < 3)}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-brand-blue px-4 py-3 text-sm font-bold text-white transition hover:bg-brand-blue/90 disabled:opacity-50"
              >
                {creating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wand2 className="h-4 w-4" />}
                {creating ? 'Creating...' : 'Plan storyboard & narration'}
              </button>
            </div>
          </div>
        </div>
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white">
        <div className="border-b border-slate-100 p-5">
          <h2 className="text-sm font-bold uppercase tracking-wide text-slate-500">Projects</h2>
        </div>
        {loading ? (
          <div className="flex items-center gap-2 p-6 text-sm text-slate-500"><Loader2 className="h-4 w-4 animate-spin" /> Loading...</div>
        ) : projects.length === 0 ? (
          <div className="p-6 text-sm text-slate-500">No projects yet — create your first text animation video above.</div>
        ) : (
          <div className="divide-y divide-slate-100">
            {projects.map((p) => {
              const stageIdx = stageOf(p);
              return (
                <div key={p.id} className={`p-4 transition ${selectedId === p.id ? 'bg-slate-50' : 'hover:bg-slate-50/60'}`}>
                  <div className="flex flex-wrap items-center gap-3">
                    <button type="button" onClick={() => selectProject(p.id)} className="flex min-w-0 flex-1 items-center gap-3 text-left">
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white">
                        <Film className="h-5 w-5 text-brand-blue" />
                      </span>
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-bold text-slate-900">{p.title}</span>
                        <span className="block text-xs text-slate-500">
                          {p.orientation} · {p.preset}{p.animation && p.animation !== 'auto' ? ` · ${p.animation}` : ''}
                          {p.target_duration_seconds ? ` · ~${formatDuration(p.target_duration_seconds)}` : ''}
                          {p.duration_seconds ? ` · rendered ${formatDuration(p.duration_seconds)}` : ''}
                        </span>
                      </span>
                    </button>
                    <div className="flex items-center gap-2">
                      <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${
                        p.status === 'ready' ? 'bg-emerald-100 text-emerald-700'
                        : p.status === 'failed' ? 'bg-red-100 text-red-700'
                        : p.status === 'plan_ready' ? 'bg-sky-100 text-sky-700'
                        : 'bg-amber-100 text-amber-700'}`}>
                        {p.status}
                      </span>
                      {p.video_url && (
                        <a href={p.video_url} target="_blank" rel="noreferrer" className="flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100">
                          <Download className="h-3.5 w-3.5" /> MP4 {formatBytes(p.video_size_bytes)}
                        </a>
                      )}
                      <button type="button" onClick={() => deleteProject(p.id)} className="rounded-lg border border-slate-200 p-2 text-slate-400 hover:bg-red-50 hover:text-red-500" aria-label="Delete project">
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                  {ACTIVE_STATUSES.has(p.status) && (
                    <div className="mt-3">
                      <div className="flex items-center justify-between text-xs text-slate-500">
                        <span>{p.stage_message || p.stage}</span>
                        <span>{p.progress}%</span>
                      </div>
                      <div className="mt-1 h-2 overflow-hidden rounded-full bg-slate-100">
                        <div className="h-full rounded-full bg-brand-blue transition-all" style={{ width: `${p.progress}%` }} />
                      </div>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {STAGES.map((s, i) => (
                          <span key={s.key} className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                            p.status === 'failed' && p.stage === s.key ? 'bg-red-100 text-red-600'
                            : i < stageIdx ? 'bg-emerald-100 text-emerald-600'
                            : i === stageIdx ? 'bg-brand-blue text-white' : 'bg-slate-100 text-slate-400'}`}>
                            {s.label}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                  {p.status === 'failed' && p.error_message && (
                    <p className="mt-2 text-xs text-red-600">{p.error_message}</p>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {project && (
        <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="flex items-center gap-2 text-lg font-extrabold text-slate-900">
              <Sparkles className="h-5 w-5 text-brand-blue" /> {project.title}
            </h2>
            <div className="flex flex-wrap gap-2">
              {['plan_ready', 'ready', 'failed'].includes(project.status) && (
                <button type="button" onClick={() => enqueue('plan')} className="flex items-center gap-2 rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-100">
                  <RefreshCw className="h-4 w-4" /> Re-plan storyboard
                </button>
              )}
              {project.status === 'plan_ready' && (
                <button type="button" onClick={() => enqueue('render')} className="flex items-center gap-2 rounded-xl bg-brand-blue px-4 py-2.5 text-sm font-bold text-white hover:bg-brand-blue/90">
                  <Clapperboard className="h-4 w-4" /> Generate video
                </button>
              )}
              {project.status === 'failed' && (
                <button type="button" onClick={() => enqueue(jobs[0]?.job_type === 'render' ? 'render' : 'plan')} className="flex items-center gap-2 rounded-xl border border-red-300 px-4 py-2.5 text-sm font-semibold text-red-600 hover:bg-red-50">
                  <RefreshCw className="h-4 w-4" /> Retry failed job
                </button>
              )}
            </div>
          </div>

          {project.status === 'failed' && project.error_message && (
            <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{project.error_message}</div>
          )}

          <div className="grid gap-4 lg:grid-cols-2">
            {previewScenes.length > 0 && (
              <div className="space-y-3 rounded-xl border border-slate-200 p-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">Storyboard preview</h3>
                  <button type="button" onClick={() => setPreviewPlaying((v) => !v)} className="flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-slate-800">
                    {previewPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                    {previewPlaying ? 'Pause' : 'Play'}
                  </button>
                </div>
                <div className="flex justify-center overflow-hidden rounded-xl border border-slate-200 bg-slate-950 p-3">
                  <div style={{ maxHeight: 420, display: 'flex' }}>
                    <Player
                      key={`${project.id}-${previewFrames}-${previewScenes.length}`}
                      component={TextAnimationsVideo}
                      durationInFrames={previewFrames}
                      fps={30}
                      compositionWidth={previewDimensions.width}
                      compositionHeight={previewDimensions.height}
                      autoPlay={previewPlaying}
                      controls
                      loop
                      style={{ maxWidth: '100%', maxHeight: 400 }}
                      inputProps={{
                        scenes: previewScenes,
                        preset: project.preset,
                        animation: project.animation,
                        brand: project.brand_line || 'Shiney Brain Academy',
                        orientation: project.orientation,
                        subtitles: project.subtitles !== false,
                        audio: {
                          musicUrl: project.audio_meta?.music?.url || null,
                          musicVolume: 0.55,
                          narration: project.narration || {},
                          sfx: project.audio_meta?.sfx || {},
                          narrationVolume: 1,
                        },
                      }}
                    />
                  </div>
                </div>
                <p className="text-xs text-slate-400">In-browser preview of the exact composition the worker renders.</p>
                {project.video_url && (
                  <div>
                    <h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500">Rendered video</h3>
                    <video src={project.video_url} controls className="w-full rounded-xl border border-slate-200" />
                    <a href={project.video_url} target="_blank" rel="noreferrer" className="mt-2 inline-flex items-center gap-1.5 text-xs font-semibold text-brand-blue hover:underline">
                      <Download className="h-3.5 w-3.5" /> Download MP4 ({formatBytes(project.video_size_bytes)})
                    </a>
                  </div>
                )}
              </div>
            )}

            <div className="space-y-3">
              {project.plan && (
                <div className="rounded-xl border border-slate-200 p-4">
                  <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">Plan</h3>
                  <p className="mt-2 text-sm text-slate-600">{project.plan.objective}</p>
                  <p className="mt-1 text-xs text-slate-400">
                    Audience: {project.plan.audience} · {project.plan.usedAI ? 'AI script' : 'deterministic fallback script'} · {project.scenes?.length || 0} scenes
                  </p>
                </div>
              )}
              <div className="max-h-[420px] space-y-2 overflow-y-auto pr-1">
                {(project.scenes || []).map((scene, index) => (
                  <div key={scene.id} className="rounded-xl border border-slate-200 p-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-md bg-slate-900 px-2 py-0.5 text-[11px] font-bold text-white">{String(index + 1).padStart(2, '0')}</span>
                      <span className="rounded-md bg-sky-50 px-2 py-0.5 text-[11px] font-semibold text-sky-700">{scene.animationMode}</span>
                      <span className="text-[11px] text-slate-400">{scene.durationSeconds}s{scene.emphasis ? ` · emphasis: ${scene.emphasis}` : ''}</span>
                    </div>
                    <p className="mt-2 text-sm font-bold text-slate-800">{scene.text}</p>
                    <p className="mt-1 text-xs text-slate-500">{scene.narration}</p>
                  </div>
                ))}
              </div>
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
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
