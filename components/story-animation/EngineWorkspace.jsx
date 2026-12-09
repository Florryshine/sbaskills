'use client';

import { useMemo, useState } from 'react';
import { Player } from '@remotion/player';
import { DEFAULT_STORY_PROJECT, normalizeStoryProject, storyDurationInFrames } from '@/lib/story-animation/schema.mjs';
import { StoryAnimationVideo } from '@/remotion/story-animation/StoryAnimationVideo';
import { Zach3DPreview } from '@/remotion/story-animation/Zach3DPreview';
import StickFigureProductionPanel from './StickFigureProductionPanel';

const ENGINE_DETAILS = {
  story: {
    eyebrow: 'INDEPENDENT 2D ENGINE',
    title: 'Story Motion 2D',
    description: 'Create character-led 2D educational and storytelling videos with scene timing, environments, expressions and camera direction.',
    capabilities: ['Procedural expressive 2D character and supported actions', 'Animated environments and scene transitions', 'Landscape, square and vertical project formats', 'Editable scene project structure'],
  },
  stick: {
    eyebrow: 'INDEPENDENT CHARACTER ENGINE',
    title: 'Stick Figure 2D',
    description: 'Create character-driven animated videos using the dedicated Canvas rig, shot choreography, camera transforms and timed captions.',
    capabilities: ['Dedicated Canvas character rig and shot timeline', 'Character actions, environments and props', 'Camera movement and transitions', 'Caption timing and dialogue-ready scene structure'],
  },
  zach: {
    eyebrow: 'INDEPENDENT 3D ENGINE',
    title: 'Zach-style 3D',
    description: 'Create cinematic 3D educational and storytelling videos with procedural characters, 3D objects, camera direction and scene animation.',
    capabilities: ['Procedural 3D human rig, materials and textures', '3D props and scene environments', 'Camera direction, posing and inverse-kinematics helpers', 'Dedicated Remotion 3D composition'],
  },
};

export default function StoryAnimationEngineWorkspace({ initialEngine }) {
  const engine = initialEngine;
  const details = ENGINE_DETAILS[engine];
  const [raw, setRaw] = useState(JSON.stringify(DEFAULT_STORY_PROJECT, null, 2));
  const [error, setError] = useState('');
  const project = useMemo(() => {
    try { return normalizeStoryProject(JSON.parse(raw)); }
    catch { return normalizeStoryProject(DEFAULT_STORY_PROJECT); }
  }, [raw]);
  const frames = storyDurationInFrames(project);
  const dimensions = project.orientation === '16:9' ? { width: 1920, height: 1080 } : project.orientation === '1:1' ? { width: 1080, height: 1080 } : { width: 1080, height: 1920 };

  const update = (value) => {
    setRaw(value);
    try { JSON.parse(value); setError(''); } catch (e) { setError(e.message); }
  };
  const loadSample = () => { setRaw(JSON.stringify(DEFAULT_STORY_PROJECT, null, 2)); setError(''); };
  const addScene = () => {
    const next = { ...project, scenes: [...project.scenes, { id: `scene-${project.scenes.length + 1}`, duration: 4, location: 'new scene', narration: 'Add your narration here.', caption: 'YOUR NEXT IDEA', action: 'point', mood: 'brave', visual: 'abstract' }] };
    setRaw(JSON.stringify(next, null, 2));
  };

  return <main className="mx-auto max-w-7xl space-y-6 p-4 sm:p-6">
    {engine === 'stick' && <StickFigureProductionPanel />}
    <header className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <p className="text-xs font-black uppercase tracking-[.24em] text-blue-700">{details.eyebrow}</p>
        <h1 className="mt-2 text-3xl font-black text-slate-950">{details.title}</h1>
        <p className="mt-2 max-w-3xl text-sm text-slate-600">{details.description}</p>
      </div>
      <span className="rounded-full bg-emerald-50 px-4 py-2 text-xs font-extrabold text-emerald-800">DEDICATED WORKSPACE</span>
    </header>

    <section className={engine === 'story' ? 'grid gap-5 xl:grid-cols-[minmax(0,1.15fr)_minmax(360px,.85fr)]' : 'grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(300px,.55fr)]'}>
      <div className="overflow-hidden rounded-3xl border border-slate-800 bg-slate-950 shadow-xl">
        <div className="flex items-center justify-between border-b border-white/10 px-4 py-3 text-white">
          <span className="text-sm font-bold">{details.title} · Engine Preview</span>
          <span className="font-mono text-xs text-slate-400">{engine === 'story' ? `${(frames / 30).toFixed(1)}s · ${project.orientation} · 30 FPS` : 'Sample scene'}</span>
        </div>
        <div className="mx-auto w-full" style={{ maxWidth: engine === 'story' ? (project.orientation === '16:9' ? 760 : 420) : 560 }}>
          {engine === 'story'
            ? <Player component={StoryAnimationVideo} inputProps={{ project }} durationInFrames={frames} fps={30} compositionWidth={dimensions.width} compositionHeight={dimensions.height} controls autoPlay={false} loop style={{ width: '100%', aspectRatio: dimensions.width + '/' + dimensions.height }} />
            : engine === 'stick'
              ? <iframe title="Stick Figure 2D animation engine" src="/story-animation/stick-figure/index.html" className="block w-full border-0" style={{ aspectRatio: '9/16', height: 'min(74vh, 746px)', minHeight: 560 }} allow="autoplay" />
              : <Player component={Zach3DPreview} durationInFrames={900} fps={30} compositionWidth={720} compositionHeight={1280} controls autoPlay={false} loop style={{ width: '100%', aspectRatio: '9/16' }} />}
        </div>
        <div className="border-t border-white/10 px-4 py-3 text-xs leading-5 text-slate-400">
          {engine === 'story' ? 'This workspace edits Story Motion projects only.' : engine === 'stick' ? 'Dedicated Canvas 2D rig and shot system. The current sample is a visual preview; narration and production export are not connected yet.' : 'Dedicated Three.js / Remotion 3D composition. The current sample demonstrates the visual system; narration and production export are not connected yet.'}
        </div>
      </div>

      <div className="space-y-4">
        {engine === 'story' && <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-black text-slate-900">Story Motion project JSON</h2>
            <span className="text-xs font-semibold text-slate-500">{project.scenes.length} scenes</span>
          </div>
          <p className="mt-1 text-xs leading-5 text-slate-500">Edit scenes, captions, actions, moods, environments and timing. The preview updates as you type.</p>
          <textarea value={raw} onChange={e => update(e.target.value)} spellCheck={false} className="mt-3 h-[560px] w-full rounded-xl border border-slate-300 bg-slate-950 p-3 font-mono text-xs leading-5 text-emerald-100 outline-none focus:border-blue-500" />
          {error && <p className="mt-2 rounded-lg bg-rose-50 p-2 text-xs text-rose-700">JSON error: {error}</p>}
          <div className="mt-3 flex flex-wrap gap-2">
            <button onClick={loadSample} className="rounded-lg bg-blue-700 px-3 py-2 text-xs font-bold text-white">Load sample story</button>
            <button onClick={addScene} disabled={!!error} className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-bold text-slate-700 disabled:opacity-40">＋ Add scene</button>
            <button onClick={() => navigator.clipboard?.writeText(raw)} className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-bold text-slate-700">Copy project JSON</button>
          </div>
        </div>}
        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <h2 className="font-black text-slate-900">Engine capabilities</h2>
          <ul className="mt-3 space-y-2 text-sm leading-6 text-slate-600">{details.capabilities.map(item => <li key={item}>• {item}</li>)}</ul>
          <p className="mt-4 rounded-xl bg-amber-50 p-3 text-xs leading-5 text-amber-900">Production pipeline work remains: topic-to-script, narration, audio synchronisation, automatic rendering, R2 export and Supabase job metadata. This page is an independent workspace, not yet a finished one-click video generator.</p>
        </div>
      </div>
    </section>
  </main>;
}
