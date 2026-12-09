'use client';

export default function StickFigureStudioPage(){
  return <main className="mx-auto max-w-7xl space-y-6 p-4 sm:p-6">
    <header><p className="text-xs font-black uppercase tracking-[.24em] text-blue-700">INDEPENDENT CHARACTER ENGINE</p><h1 className="mt-2 text-3xl font-black text-slate-950">Stick Figure 2D</h1><p className="mt-2 max-w-3xl text-sm text-slate-600">Character-driven animation with its own rig, shot choreography, actions, backgrounds and props. This workspace is isolated from Story Motion and Zach-style 3D.</p></header>
    <section className="overflow-hidden rounded-3xl border border-slate-800 bg-slate-950 shadow-xl"><div className="border-b border-white/10 px-4 py-3 text-sm font-bold text-white">Stick Figure engine preview</div><div className="mx-auto max-w-xl"><iframe title="Stick Figure 2D animation engine" src="/story-animation/stick-figure/index.html" className="block w-full border-0" style={{aspectRatio:'9/16',height:'min(78vh, 800px)',minHeight:560}} allow="autoplay"/></div><p className="border-t border-white/10 px-4 py-3 text-xs leading-5 text-slate-400">Independent Canvas 2D character rig and sample timeline. Production narration, topic-to-video generation and MP4 export are not yet connected.</p></section>
  </main>;
}
