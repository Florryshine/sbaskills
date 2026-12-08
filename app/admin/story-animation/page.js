'use client';

import { useMemo, useState } from 'react';
import { Player } from '@remotion/player';
import { DEFAULT_STORY_PROJECT, normalizeStoryProject, storyDurationInFrames } from '@/lib/story-animation/schema.mjs';
import { StoryAnimationVideo } from '@/remotion/story-animation/StoryAnimationVideo';

export default function StoryAnimationStudioPage() {
  const [raw,setRaw] = useState(JSON.stringify(DEFAULT_STORY_PROJECT,null,2));
  const [error,setError] = useState('');
  const project = useMemo(()=>{try{return normalizeStoryProject(JSON.parse(raw));}catch{return normalizeStoryProject(DEFAULT_STORY_PROJECT);}},[raw]);
  const frames = storyDurationInFrames(project);
  const dimensions = project.orientation==='16:9'?{width:1920,height:1080}:project.orientation==='1:1'?{width:1080,height:1080}:{width:1080,height:1920};
  const update = (value) => {setRaw(value);try{JSON.parse(value);setError('');}catch(e){setError(e.message);}};
  const loadSample = () => {setRaw(JSON.stringify(DEFAULT_STORY_PROJECT,null,2));setError('');};
  const addScene = () => {const next={...project,scenes:[...project.scenes,{id:`scene-${project.scenes.length+1}`,duration:4,location:'new scene',narration:'Add your narration here.',caption:'YOUR NEXT IDEA',action:'point',mood:'brave',visual:'abstract'}]};setRaw(JSON.stringify(next,null,2));};
  return <main className="mx-auto max-w-7xl space-y-6 p-4 sm:p-6">
    <header className="flex flex-wrap items-end justify-between gap-3">
      <div><p className="text-xs font-black uppercase tracking-[.24em] text-blue-700">NEW INDEPENDENT ENGINE · STORY MOTION</p><h1 className="mt-2 text-3xl font-black text-slate-950">Story Animation Studio</h1><p className="mt-2 max-w-3xl text-sm text-slate-600">A shot-based 2D animation engine adapted from the forked animation systems: procedural character rig, animated environments, timed scenes, camera movement and kinetic captions. Runs locally in the SBA Remotion player.</p></div>
      <span className="rounded-full bg-emerald-50 px-4 py-2 text-xs font-extrabold text-emerald-800">LOCAL PREVIEW · NO PAID API</span>
    </header>
    <section className="grid gap-5 xl:grid-cols-[minmax(0,1.15fr)_minmax(360px,.85fr)]">
      <div className="overflow-hidden rounded-3xl border border-slate-800 bg-slate-950 shadow-xl">
        <div className="flex items-center justify-between border-b border-white/10 px-4 py-3 text-white"><span className="text-sm font-bold">Live animation preview</span><span className="font-mono text-xs text-slate-400">{(frames/30).toFixed(1)}s · {project.orientation} · 30 FPS</span></div>
        <div className="mx-auto w-full" style={{maxWidth:project.orientation==='16:9'?760:420}}>
          <Player component={StoryAnimationVideo} inputProps={{project}} durationInFrames={frames} fps={30} compositionWidth={dimensions.width} compositionHeight={dimensions.height} controls autoPlay={false} loop style={{width:'100%',aspectRatio:`${dimensions.width}/${dimensions.height}`}} />
        </div>
        <div className="border-t border-white/10 px-4 py-3 text-xs leading-5 text-slate-400">Preview uses deterministic frame-based animation. Scrub, pause and replay to inspect each shot. This first test build previews in-browser; MP4 export and worker publishing are the next integration step.</div>
      </div>
      <div className="space-y-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between gap-2"><h2 className="font-black text-slate-900">Animation project JSON</h2><span className="text-xs font-semibold text-slate-500">{project.scenes.length} scenes</span></div>
          <p className="mt-1 text-xs leading-5 text-slate-500">Edit the scene list, captions, actions, moods, environments and timing. The preview updates as you type.</p>
          <textarea value={raw} onChange={e=>update(e.target.value)} spellCheck={false} className="mt-3 h-[560px] w-full rounded-xl border border-slate-300 bg-slate-950 p-3 font-mono text-xs leading-5 text-emerald-100 outline-none focus:border-blue-500" />
          {error&&<p className="mt-2 rounded-lg bg-rose-50 p-2 text-xs text-rose-700">JSON error: {error}</p>}
          <div className="mt-3 flex flex-wrap gap-2"><button onClick={loadSample} className="rounded-lg bg-blue-700 px-3 py-2 text-xs font-bold text-white">Load sample story</button><button onClick={addScene} disabled={!!error} className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-bold text-slate-700 disabled:opacity-40">＋ Add scene</button><button onClick={()=>navigator.clipboard?.writeText(raw)} className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-bold text-slate-700">Copy project JSON</button></div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-5"><h2 className="font-black text-slate-900">Current capabilities</h2><ul className="mt-3 space-y-2 text-sm leading-6 text-slate-600"><li>• Procedural expressive character with idle, look, bounce, grow, wave, walk and point actions.</li><li>• Five animated environments plus classroom, city and abstract scenes.</li><li>• Per-scene duration, location label, caption, mood and transition fade.</li><li>• Vertical, landscape and square composition sizing.</li><li>• JSON-first project format for future script generation and worker rendering.</li></ul></div>
      </div>
    </section>
  </main>;
}
