'use client';

import {Player} from '@remotion/player';
import {Zach3DPreview} from '@/remotion/story-animation/Zach3DPreview';

export default function Zach3DStudioPage(){
  return <main className="mx-auto max-w-7xl space-y-6 p-4 sm:p-6">
    <header><p className="text-xs font-black uppercase tracking-[.24em] text-blue-700">INDEPENDENT 3D ENGINE</p><h1 className="mt-2 text-3xl font-black text-slate-950">Zach-style 3D</h1><p className="mt-2 max-w-3xl text-sm text-slate-600">Cinematic 3D storytelling with its own character rig, materials, environments, props, animation and camera direction.</p></header>
    <section className="overflow-hidden rounded-3xl border border-slate-800 bg-slate-950 shadow-xl"><div className="border-b border-white/10 px-4 py-3 text-sm font-bold text-white">Zach-style 3D preview</div><div className="mx-auto max-w-xl"><Player component={Zach3DPreview} durationInFrames={900} fps={30} compositionWidth={720} compositionHeight={1280} controls loop style={{width:'100%',aspectRatio:'9/16'}}/></div><p className="border-t border-white/10 px-4 py-3 text-xs leading-5 text-slate-400">Independent Three.js / Remotion preview. Topic-to-video generation, narration and production export are not yet connected.</p></section>
  </main>;
}
