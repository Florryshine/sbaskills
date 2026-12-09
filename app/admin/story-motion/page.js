'use client';

import {useMemo,useState} from 'react';
import {Player} from '@remotion/player';
import {DEFAULT_STORY_PROJECT,normalizeStoryProject,storyDurationInFrames} from '@/lib/story-animation/schema.mjs';
import {StoryAnimationVideo} from '@/remotion/story-animation/StoryAnimationVideo';

export default function StoryMotionStudioPage(){
  const [raw,setRaw]=useState(JSON.stringify(DEFAULT_STORY_PROJECT,null,2));
  const [error,setError]=useState('');
  const project=useMemo(()=>{try{return normalizeStoryProject(JSON.parse(raw));}catch{return normalizeStoryProject(DEFAULT_STORY_PROJECT);}},[raw]);
  const frames=storyDurationInFrames(project);
  const dimensions=project.orientation==='16:9'?{width:1920,height:1080}:project.orientation==='1:1'?{width:1080,height:1080}:{width:1080,height:1920};
  function update(value){setRaw(value);try{JSON.parse(value);setError('');}catch(e){setError(e.message);}}
  function addScene(){const next={...project,scenes:[...project.scenes,{id:`scene-${project.scenes.length+1}`,duration:4,location:'new scene',narration:'Add your narration here.',caption:'YOUR NEXT IDEA',action:'point',mood:'brave',visual:'abstract'}]};setRaw(JSON.stringify(next,null,2));}
  return <main className="mx-auto max-w-7xl space-y-6 p-4 sm:p-6">
    <header><p className="text-xs font-black uppercase tracking-[.24em] text-blue-700">INDEPENDENT 2D ENGINE</p><h1 className="mt-2 text-3xl font-black text-slate-950">Story Motion 2D</h1><p className="mt-2 text-sm text-slate-600">Create scene-based 2D educational and storytelling animations. This workspace controls Story Motion only.</p></header>
    <section className="grid gap-5 xl:grid-cols-[minmax(0,1.15fr)_minmax(360px,.85fr)]">
      <div className="overflow-hidden rounded-3xl border border-slate-800 bg-slate-950 shadow-xl">
        <div className="border-b border-white/10 px-4 py-3 text-sm font-bold text-white">Story Motion preview · {(frames/30).toFixed(1)}s</div>
        <Player component={StoryAnimationVideo} inputProps={{project}} durationInFrames={frames} fps={30} compositionWidth={dimensions.width} compositionHeight={dimensions.height} controls loop style={{width:'100%',aspectRatio:`${dimensions.width}/${dimensions.height}`}} />
      </div>
      <div className="rounded-2xl border border-slate-200 bg-white p-5"><h2 className="font-black text-slate-900">Story project editor</h2><p className="mt-1 text-xs text-slate-500">Edit scenes, captions, actions, moods, environments and timing.</p><textarea value={raw} onChange={e=>update(e.target.value)} spellCheck={false} className="mt-3 h-[560px] w-full rounded-xl border border-slate-300 bg-slate-950 p-3 font-mono text-xs leading-5 text-emerald-100"/>{error&&<p className="mt-2 text-xs text-rose-700">JSON error: {error}</p>}<button onClick={addScene} disabled={!!error} className="mt-3 rounded-lg bg-blue-700 px-3 py-2 text-xs font-bold text-white disabled:opacity-40">＋ Add scene</button></div>
    </section>
  </main>;
}
