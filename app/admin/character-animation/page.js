'use client';

// app/admin/character-animation/page.js
// Visual editor for the Camera-Directed Character Animation Engine.
// Script -> parse -> visual editing (characters, environments, actions,
// camera shots, timeline) -> in-browser Remotion preview -> render job.
// The preview runs the same evaluation path as the final render, so what you
// see here is what the worker produces.

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Player } from '@remotion/player';
import { CharacterEngineVideo } from '@/remotion/character-engine/CharacterEngineVideo';
import {
  SHOTS, ACTIONS, ENVIRONMENTS, sampleProject, projectDuration,
} from '@/lib/character-engine/schema';

const ENV_LABELS = { classroom: 'Classroom', laboratory: 'Laboratory', studio: 'Studio', street: 'Street', abstract: 'Abstract stage' };
const SHOT_LABELS = {
  wide: 'Wide', medium: 'Medium', closeUp: 'Close-up', extremeCloseUp: 'Extreme close-up',
  overShoulder: 'Over-the-shoulder', highAngle: 'High angle', lowAngle: 'Low angle', twoShot: 'Two-shot', custom: 'Custom',
};
const ACTION_LABELS = {
  idle: 'Idle', walk: 'Walk', run: 'Run', wave: 'Wave', point: 'Point', present: 'Present / gesture',
  nod: 'Nod', shake: 'Shake head', talk: 'Talk (gestures)', reactSurprise: 'Surprised', reactConfused: 'Confused',
  cheer: 'Cheer', laugh: 'Laugh', sit: 'Sit', stand: 'Stand', turn: 'Turn', lookAt: 'Look',
};
const TARGETS = ['board', 'desk', 'door', 'window', 'experiment', 'centre'];

const clone = (o) => JSON.parse(JSON.stringify(o));

export default function CharacterAnimationStudioPage() {
  const [tab, setTab] = useState('script');
  const [script, setScript] = useState('');
  const [project, setProject] = useState(null);
  const [unparsed, setUnparsed] = useState([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('Paste a directing script or load the sample to begin.');
  const [jobs, setJobs] = useState([]);
  const [activeScene, setActiveScene] = useState(0);
  const [renderTitle, setRenderTitle] = useState('');

  const loadJobs = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/character-animation');
      const data = await res.json();
      if (data.jobs) setJobs(data.jobs);
    } catch { /* list is best-effort */ }
  }, []);
  useEffect(() => { loadJobs(); }, [loadJobs]);

  const loadSample = async () => {
    setBusy(true);
    try {
      const res = await fetch('/api/admin/character-animation/parse', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sample: true }),
      });
      const data = await res.json();
      if (data.project) {
        setProject(data.project);
        setRenderTitle(data.project.title);
        setTab('editor');
        setMessage('Sample project loaded. Edit anything below, then preview or render.');
      } else setMessage(data.error || 'Could not load sample.');
    } finally { setBusy(false); }
  };

  const parseScriptText = async () => {
    if (!script.trim()) { setMessage('Write or paste a script first.'); return; }
    setBusy(true);
    try {
      const res = await fetch('/api/admin/character-animation/parse', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ script }),
      });
      const data = await res.json();
      if (data.project) {
        setProject(data.project);
        setUnparsed(data.unparsed || []);
        setRenderTitle(data.project.title);
        setActiveScene(0);
        setTab('editor');
        setMessage(`Parsed ${data.project.scenes.length} scene(s).${(data.unparsed || []).length ? ` ${data.unparsed.length} line(s) need manual attention.` : ''}`);
      } else setMessage(data.error || 'Parse failed.');
    } finally { setBusy(false); }
  };

  // ---- project mutation helpers ----
  const updateScene = (idx, patch) => {
    setProject((p) => {
      const scenes = p.scenes.map((s, i) => (i === idx ? { ...s, ...patch } : s));
      return { ...p, scenes };
    });
  };
  const updateCharacter = (idx, patch) => {
    setProject((p) => {
      const characters = p.characters.map((c, i) => (i === idx ? { ...c, ...patch } : c));
      return { ...p, characters };
    });
  };
  const addScene = () => {
    setProject((p) => ({
      ...p,
      scenes: [...p.scenes, {
        id: `scene-${p.scenes.length + 1}`, duration: 8,
        environment: { type: 'classroom', seed: 1 },
        cast: [{ charId: p.characters[0].id, x: 0, z: 0, facing: 1 }],
        actions: [], camera: [{ do: 'shot', shot: 'wide', at: 0, dur: 8, ease: 'easeInOut' }],
        overlays: [], dialogue: [], transition: { type: 'fade', dur: 0.5 },
      }],
    }));
    setActiveScene(project.scenes.length);
  };
  const removeScene = (idx) => {
    setProject((p) => ({ ...p, scenes: p.scenes.filter((_, i) => i !== idx) }));
    setActiveScene(0);
  };

  const duration = useMemo(() => (project ? projectDuration(project) : 0), [project]);

  // ---- render ----
  const submitRender = async () => {
    setBusy(true);
    setMessage('Queueing render…');
    try {
      const res = await fetch('/api/admin/character-animation', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ project: clone(project), title: renderTitle || project.title }),
      });
      const data = await res.json();
      if (data.id) {
        setMessage(`Render queued (${data.id}). The worker picks it up within ~15 seconds.`);
        loadJobs();
      } else setMessage(data.error || 'Could not queue render.');
    } finally { setBusy(false); }
  };

  const retryJob = async (id) => {
    await fetch('/api/admin/character-animation', {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, action: 'retry' }),
    });
    loadJobs();
  };

  const scene = project && project.scenes[activeScene];

  return (
    <main className="mx-auto max-w-7xl space-y-6 p-4 sm:p-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-bold">Character Animation Studio</h1>
        <p className="text-sm text-gray-500">
          Camera-directed character animation: character + environment + actions + camera direction + timeline.
        </p>
      </header>

      <nav className="flex gap-2">
        {[['script', '1 · Script'], ['editor', '2 · Editor'], ['preview', '3 · Preview & Render']].map(([key, label]) => (
          <button
            key={key}
            onClick={() => setTab(key)}
            className={`rounded-lg px-4 py-2 text-sm font-medium ${tab === key ? 'bg-blue-600 text-white' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'}`}
          >{label}</button>
        ))}
      </nav>

      {message && <div className="rounded-lg border border-blue-200 bg-blue-50 px-4 py-2 text-sm text-blue-800">{message}</div>}

      {tab === 'script' && (
        <section className="space-y-3">
          <div className="flex flex-wrap gap-2">
            <button onClick={parseScriptText} disabled={busy} className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-50">Parse script</button>
            <button onClick={loadSample} disabled={busy} className="rounded-lg bg-gray-100 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-200">Load sample project</button>
          </div>
          <textarea
            value={script}
            onChange={(e) => setScript(e.target.value)}
            rows={18}
            placeholder={'SCENE 1:\nDuration: 10 seconds.\nEnvironment: Classroom.\nCharacter: Teacher 1.\n\n0-3 seconds:\nWide camera shot.\nTeacher stands beside the chalkboard.\n\n3-6 seconds:\nCamera moves closer.\nTeacher raises the right hand.\n\n6-10 seconds:\nMedium shot.\nTeacher points towards the chalkboard.'}
            className="w-full rounded-lg border border-gray-300 p-3 font-mono text-sm"
          />
          <details className="text-sm text-gray-600">
            <summary className="cursor-pointer font-medium">Script format cheatsheet</summary>
            <ul className="mt-2 list-disc space-y-1 pl-5">
              <li><code>SCENE n:</code> starts a scene; <code>Duration: N seconds.</code>; <code>Environment:</code> Classroom / Laboratory / Studio / Street; <code>Character:</code> Name 1, Name 2.</li>
              <li>Time blocks: <code>0-3 seconds:</code> — following lines apply inside that window.</li>
              <li>Camera lines: wide shot, medium shot, close-up, extreme close-up, over-the-shoulder, high-angle, low-angle, two-shot; name a target (chalkboard, desk, door, window, experiment) or a character.</li>
              <li>Action lines: waves, points at, nods, talks, walks from door to desk, runs, sits, turns around, surprised, confused, cheers, laughs.</li>
              <li>Dialogue: <code>Teacher: &quot;Welcome to class!&quot;</code></li>
            </ul>
          </details>
        </section>
      )}

      {tab === 'editor' && project && (
        <section className="grid gap-6 lg:grid-cols-[280px_1fr]">
          <aside className="space-y-4">
            <div className="rounded-xl border p-3">
              <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-gray-500">Characters</h2>
              {project.characters.map((c, i) => (
                <div key={c.id} className="mb-3 space-y-1">
                  <input
                    value={c.name}
                    onChange={(e) => updateCharacter(i, { name: e.target.value })}
                    className="w-full rounded border px-2 py-1 text-sm font-medium"
                  />
                  <div className="flex gap-1">
                    {[['skin', c.skin], ['hair', c.hair], ['shirt', c.shirt], ['trousers', c.trousers]].map(([k, v]) => (
                      <input
                        key={k}
                        type="color"
                        title={k}
                        value={v}
                        onChange={(e) => updateCharacter(i, { [k]: e.target.value })}
                        className="h-7 w-7 cursor-pointer rounded border"
                      />
                    ))}
                  </div>
                </div>
              ))}
            </div>
            <div className="rounded-xl border p-3">
              <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-gray-500">Scenes</h2>
              <ul className="space-y-1">
                {project.scenes.map((s, i) => (
                  <li key={s.id}>
                    <button
                      onClick={() => setActiveScene(i)}
                      className={`w-full rounded px-2 py-1 text-left text-sm ${i === activeScene ? 'bg-blue-600 text-white' : 'hover:bg-gray-100'}`}
                    >{i + 1}. {s.id} ({s.duration}s)</button>
                  </li>
                ))}
              </ul>
              <button onClick={addScene} className="mt-2 w-full rounded bg-gray-100 px-2 py-1 text-sm hover:bg-gray-200">+ Add scene</button>
            </div>
          </aside>

          {scene && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-end gap-3 rounded-xl border p-3">
                <label className="text-sm">
                  <span className="block text-gray-500">Scene ID</span>
                  <input value={scene.id} onChange={(e) => updateScene(activeScene, { id: e.target.value })} className="rounded border px-2 py-1" />
                </label>
                <label className="text-sm">
                  <span className="block text-gray-500">Duration (s)</span>
                  <input type="number" min={1} step={0.5} value={scene.duration} onChange={(e) => updateScene(activeScene, { duration: Number(e.target.value) || 1 })} className="w-24 rounded border px-2 py-1" />
                </label>
                <label className="text-sm">
                  <span className="block text-gray-500">Environment</span>
                  <select value={scene.environment.type} onChange={(e) => updateScene(activeScene, { environment: { ...scene.environment, type: e.target.value } })} className="rounded border px-2 py-1">
                    {ENVIRONMENTS.map((e) => <option key={e} value={e}>{ENV_LABELS[e]}</option>)}
                  </select>
                </label>
                <label className="text-sm">
                  <span className="block text-gray-500">Transition</span>
                  <select value={scene.transition?.type || 'fade'} onChange={(e) => updateScene(activeScene, { transition: { ...scene.transition, type: e.target.value } })} className="rounded border px-2 py-1">
                    {['fade', 'none', 'wipe', 'zoomThrough'].map((t) => <option key={t} value={t}>{t}</option>)}
                  </select>
                </label>
                <button onClick={() => removeScene(activeScene)} className="ml-auto rounded bg-red-50 px-3 py-1 text-sm text-red-600 hover:bg-red-100">Delete scene</button>
              </div>

              <div className="rounded-xl border p-3">
                <h3 className="mb-2 text-sm font-semibold">Cast positions</h3>
                {scene.cast.map((m, i) => (
                  <div key={m.charId} className="mb-2 flex flex-wrap items-center gap-2 text-sm">
                    <span className="w-28 font-medium">{(project.characters.find((c) => c.id === m.charId) || {}).name || m.charId}</span>
                    <label>X <input type="number" step={0.5} value={m.x} onChange={(e) => updateScene(activeScene, { cast: scene.cast.map((c, j) => (j === i ? { ...c, x: Number(e.target.value) } : c)) })} className="w-20 rounded border px-1 py-0.5" /></label>
                    <label>Facing
                      <select value={m.facing} onChange={(e) => updateScene(activeScene, { cast: scene.cast.map((c, j) => (j === i ? { ...c, facing: Number(e.target.value) } : c)) })} className="rounded border px-1 py-0.5">
                        <option value={1}>Right</option>
                        <option value={-1}>Left</option>
                      </select>
                    </label>
                  </div>
                ))}
              </div>

              <div className="rounded-xl border p-3">
                <h3 className="mb-2 text-sm font-semibold">Camera direction</h3>
                {scene.camera.map((c, i) => (
                  <div key={i} className="mb-2 flex flex-wrap items-center gap-2 text-sm">
                    <select
                      value={c.shot}
                      onChange={(e) => updateScene(activeScene, { camera: scene.camera.map((x, j) => (j === i ? { ...x, shot: e.target.value } : x)) })}
                      className="rounded border px-1 py-0.5"
                    >{SHOTS.map((s) => <option key={s} value={s}>{SHOT_LABELS[s]}</option>)}</select>
                    <select
                      value={c.target || ''}
                      onChange={(e) => updateScene(activeScene, { camera: scene.camera.map((x, j) => (j === i ? { ...x, target: e.target.value || undefined } : x)) })}
                      className="rounded border px-1 py-0.5"
                    >
                      <option value="">Target…</option>
                      {TARGETS.map((t) => <option key={t} value={t}>{t}</option>)}
                      {project.characters.map((ch) => <option key={ch.id} value={ch.id}>{ch.name}</option>)}
                    </select>
                    <label>at <input type="number" min={0} step={0.5} value={c.at || 0} onChange={(e) => updateScene(activeScene, { camera: scene.camera.map((x, j) => (j === i ? { ...x, at: Number(e.target.value) } : x)) })} className="w-16 rounded border px-1 py-0.5" />s</label>
                    <label>dur <input type="number" min={0.5} step={0.5} value={c.dur || scene.duration} onChange={(e) => updateScene(activeScene, { camera: scene.camera.map((x, j) => (j === i ? { ...x, dur: Number(e.target.value) } : x)) })} className="w-16 rounded border px-1 py-0.5" />s</label>
                    <button onClick={() => updateScene(activeScene, { camera: scene.camera.filter((_, j) => j !== i) })} className="text-red-500">✕</button>
                  </div>
                ))}
                <button
                  onClick={() => updateScene(activeScene, { camera: [...scene.camera, { do: 'shot', shot: 'medium', at: 0, dur: 3, ease: 'easeInOut' }] })}
                  className="rounded bg-gray-100 px-2 py-1 text-sm hover:bg-gray-200"
                >+ Camera shot</button>
              </div>

              <div className="rounded-xl border p-3">
                <h3 className="mb-2 text-sm font-semibold">Actions</h3>
                {scene.actions.map((a, i) => (
                  <div key={i} className="mb-2 flex flex-wrap items-center gap-2 text-sm">
                    <select
                      value={a.charId}
                      onChange={(e) => updateScene(activeScene, { actions: scene.actions.map((x, j) => (j === i ? { ...x, charId: e.target.value } : x)) })}
                      className="rounded border px-1 py-0.5"
                    >{project.characters.map((ch) => <option key={ch.id} value={ch.id}>{ch.name}</option>)}</select>
                    <select
                      value={a.do}
                      onChange={(e) => updateScene(activeScene, { actions: scene.actions.map((x, j) => (j === i ? { ...x, do: e.target.value } : x)) })}
                      className="rounded border px-1 py-0.5"
                    >{ACTIONS.map((s) => <option key={s} value={s}>{ACTION_LABELS[s]}</option>)}</select>
                    <label>at <input type="number" min={0} step={0.5} value={a.at || 0} onChange={(e) => updateScene(activeScene, { actions: scene.actions.map((x, j) => (j === i ? { ...x, at: Number(e.target.value) } : x)) })} className="w-16 rounded border px-1 py-0.5" />s</label>
                    <label>dur <input type="number" min={0.2} step={0.5} value={a.dur || 1.5} onChange={(e) => updateScene(activeScene, { actions: scene.actions.map((x, j) => (j === i ? { ...x, dur: Number(e.target.value) } : x)) })} className="w-16 rounded border px-1 py-0.5" />s</label>
                    <button onClick={() => updateScene(activeScene, { actions: scene.actions.filter((_, j) => j !== i) })} className="text-red-500">✕</button>
                  </div>
                ))}
                <button
                  onClick={() => updateScene(activeScene, { actions: [...scene.actions, { charId: scene.cast[0]?.charId, do: 'wave', at: 0.5, dur: 1.5 }] })}
                  className="rounded bg-gray-100 px-2 py-1 text-sm hover:bg-gray-200"
                >+ Action</button>
              </div>

              {unparsed.length > 0 && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm">
                  <h3 className="font-semibold text-amber-800">Lines the parser did not understand</h3>
                  <ul className="mt-1 list-disc pl-5 text-amber-800">
                    {unparsed.map((u) => <li key={u.line}>line {u.line}: “{u.text}”</li>)}
                  </ul>
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {tab === 'preview' && project && (
        <section className="space-y-4">
          <div className="mx-auto w-full max-w-4xl overflow-hidden rounded-xl border bg-black">
            <Player
              component={CharacterEngineVideo}
              inputProps={{ project: clone(project) }}
              durationInFrames={Math.max(2, Math.ceil(duration * project.fps))}
              fps={project.fps}
              compositionWidth={project.width}
              compositionHeight={project.height}
              style={{ width: '100%' }}
              controls
              loop
            />
          </div>
          <div className="flex flex-wrap items-end gap-3">
            <label className="text-sm">
              <span className="block text-gray-500">Title</span>
              <input value={renderTitle} onChange={(e) => setRenderTitle(e.target.value)} className="rounded border px-2 py-1" />
            </label>
            <label className="text-sm">
              <span className="block text-gray-500">Orientation / resolution</span>
              <span className="block">{project.orientation} · {project.resolution} · {project.width}×{project.height}</span>
            </label>
            <button onClick={submitRender} disabled={busy} className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-50">Render video</button>
            <span className="text-sm text-gray-500">Total: {duration.toFixed(1)}s · 720p/1080p set per project JSON.</span>
          </div>

          <div className="rounded-xl border">
            <h2 className="border-b px-4 py-2 text-sm font-semibold">Render jobs</h2>
            <table className="w-full text-sm">
              <thead><tr className="text-left text-gray-500">
                <th className="px-4 py-2">Title</th><th>Status</th><th>Created</th><th>Video</th><th></th>
              </tr></thead>
              <tbody>
                {jobs.map((j) => (
                  <tr key={j.id} className="border-t">
                    <td className="px-4 py-2">{j.title}</td>
                    <td className="px-4 py-2">
                      <span className={`rounded px-2 py-0.5 text-xs ${j.status === 'completed' ? 'bg-green-100 text-green-700' : j.status === 'failed' ? 'bg-red-100 text-red-700' : 'bg-blue-100 text-blue-700'}`}>{j.status}{j.stage_message ? ` · ${j.stage_message}` : ''}</span>
                      {j.error_message && <div className="text-xs text-red-500">{j.error_message}</div>}
                    </td>
                    <td className="px-4 py-2 text-gray-500">{new Date(j.created_at).toLocaleString()}</td>
                    <td className="px-4 py-2">
                      {j.video_url ? <a href={j.video_url} target="_blank" rel="noreferrer" className="text-blue-600 underline">Download</a> : '—'}
                    </td>
                    <td className="px-4 py-2">
                      {j.status === 'failed' && <button onClick={() => retryJob(j.id)} className="text-blue-600 underline">Retry</button>}
                    </td>
                  </tr>
                ))}
                {!jobs.length && <tr><td className="px-4 py-3 text-gray-500" colSpan={5}>No jobs yet.</td></tr>}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </main>
  );
}
