'use client';

import { useMemo, useState } from 'react';
import { TEMPLATE_CATALOG, getTemplateById } from '@/lib/template-studio/catalog.mjs';

const themes = {
  kurzgesagt:['#10172F','#F5F5FF','#45D9CB','#F6B84B'],
  'dan-koe':['#111111','#F6F0E8','#D6A45E','#77716A'],
  breakdown:['#F6F7FA','#17233A','#2876C7','#F1B93C'],
  graph:['#101B2C','#F6F8FC','#40C4A3','#F0B84A'],
  'map-route':['#E9E6D9','#283A3A','#D65B45','#668C78'],
  'low-poly':['#1C2D3B','#FFFFFF','#62B8A8','#E6A65C'],
  minecraft:['#6A9CBA','#FFFFFF','#78B84B','#8A6343'],
  'minimalistic-graphics':['#F3F6F5','#26343A','#27766E','#A9CFC7'],
};

function Artwork({ template, topic }) {
  const [bg,fg,accent,secondary] = themes[template.id];
  const label = (topic.trim() || 'YOUR TOPIC').slice(0,32).toUpperCase();
  return <div className="relative aspect-video w-full overflow-hidden rounded-xl" style={{background:bg,color:fg}}>
    <div className="absolute left-3 top-2 z-10 text-[9px] font-black uppercase tracking-[.2em] opacity-70">{template.name}</div>
    {template.id === 'kurzgesagt' && <svg viewBox="0 0 640 360" className="h-full w-full"><circle cx="210" cy="190" r="135" fill="none" stroke="#8276D8" strokeWidth="3"/><circle cx="210" cy="190" r="88" fill="none" stroke="#8276D8" strokeWidth="3"/><circle cx="210" cy="190" r="48" fill={secondary}/><circle cx="210" cy="190" r="25" fill="#FF6B67"/><circle cx="340" cy="190" r="13" fill={accent}><animate attributeName="cx" values="340;80;340" dur="4s" repeatCount="indefinite"/></circle><text x="380" y="165" fill="white" fontSize="22" fontWeight="bold">{label.slice(0,18)}</text><text x="380" y="195" fill="#B9C2F4" fontSize="13">A universe of ideas</text></svg>}
    {template.id === 'dan-koe' && <div className="absolute inset-0 flex flex-col items-center justify-center px-8 text-center"><div className="font-serif text-3xl font-black leading-none">{label.slice(0,26)}</div><div className="mt-5 h-1 w-3/5" style={{background:accent}}/><div className="mt-4 text-[9px] uppercase tracking-[.3em]" style={{color:accent}}>THOUGHTS BECOME ACTION</div><div className="absolute -right-10 -top-16 h-48 w-48 rounded-full border opacity-20" style={{borderColor:accent}}/></div>}
    {template.id === 'breakdown' && <div className="absolute inset-0 flex flex-col justify-center gap-2 px-10 pt-6"><div className="mb-1 text-center text-sm font-black">{label.slice(0,28)}</div>{['UNDERSTAND THE PROBLEM','BREAK IT INTO STEPS','CONNECT THE RESULT'].map((s,i)=><div key={s} className="flex items-center gap-3 rounded-lg bg-white px-3 py-2 text-[10px] font-bold text-slate-800"><span className="flex h-6 w-6 items-center justify-center rounded-full text-white" style={{background:accent}}>{i+1}</span>{s}<span className="ml-auto text-lg" style={{color:accent}}>→</span></div>)}</div>}
    {template.id === 'graph' && <svg viewBox="0 0 640 360" className="h-full w-full"><text x="65" y="55" fill="white" fontSize="20" fontWeight="bold">{label.slice(0,28)}</text>{[100,160,220,280].map(y=><line key={y} x1="65" y1={y} x2="570" y2={y} stroke="white" opacity=".14"/>)}<path d="M80 275 L190 235 L290 250 L390 150 L520 78" fill="none" stroke={accent} strokeWidth="8" strokeLinecap="round" strokeLinejoin="round" strokeDasharray="650"><animate attributeName="stroke-dashoffset" from="650" to="0" dur="2s" fill="freeze"/></path>{[[80,275],[190,235],[290,250],[390,150],[520,78]].map(([x,y],i)=><circle key={i} cx={x} cy={y} r="8" fill={secondary}/>)}</svg>}
    {template.id === 'map-route' && <svg viewBox="0 0 640 360" className="h-full w-full"><path d="M0 85 Q110 30 200 110 T390 90 T640 140 M-20 260 Q120 190 230 260 T430 235 T660 290 M130 -20 Q160 90 125 180 T170 380 M430 -20 Q390 90 455 180 T420 380" fill="none" stroke="#A8B5A0" strokeWidth="20" opacity=".5"/><path d="M105 260 Q180 200 240 210 T370 125 T520 95" fill="none" stroke={accent} strokeWidth="6" strokeDasharray="10 9"><animate attributeName="stroke-dashoffset" from="180" to="0" dur="4s" repeatCount="indefinite"/></path>{[[105,260],[240,210],[370,125],[520,95]].map(([x,y],i)=><circle key={i} cx={x} cy={y} r="12" fill={accent}/>) }<text x="30" y="42" fill={fg} fontSize="18" fontWeight="bold">{label.slice(0,30)}</text></svg>}
    {template.id === 'low-poly' && <svg viewBox="0 0 640 360" className="h-full w-full"><polygon points="0,270 190,90 360,270" fill="#2E8D88"/><polygon points="190,90 360,270 270,45" fill="#51B7A8"/><polygon points="190,90 270,45 360,270" fill="#246C70"/><polygon points="360,270 500,80 680,280" fill="#D79C58"/><polygon points="500,80 680,280 560,40" fill="#F0BC70"/><polygon points="500,80 560,40 680,280" fill="#A76E42"/><circle cx="320" cy="92" r="32" fill="#F2D28A"/><text x="320" y="330" textAnchor="middle" fill="white" fontSize="17" fontWeight="bold">{label.slice(0,30)}</text></svg>}
    {template.id === 'minecraft' && <svg viewBox="0 0 640 360" className="h-full w-full"><rect y="220" width="640" height="140" fill="#805B3B"/><rect y="205" width="640" height="40" fill="#6BA347"/>{Array.from({length:8},(_,i)=><rect key={i} x={i*80} y="205" width="80" height="40" fill={i%2?'#76B94B':'#639B3E'} stroke="#4C7B32" strokeWidth="3"/>)}<rect x="275" y="115" width="78" height="78" fill="#D9A77D" stroke="#654B3B" strokeWidth="5"/><rect x="265" y="194" width="98" height="75" fill="#3979C5" stroke="#244D80" strokeWidth="5"/><rect x="275" y="268" width="30" height="65" fill="#374D86"/><rect x="323" y="268" width="30" height="65" fill="#374D86"/><text x="320" y="42" textAnchor="middle" fill="white" fontSize="18" fontWeight="bold">{label.slice(0,30)}</text></svg>}
    {template.id === 'minimalistic-graphics' && <svg viewBox="0 0 640 360" className="h-full w-full"><text x="320" y="62" textAnchor="middle" fill={fg} fontSize="22" fontWeight="bold">{label.slice(0,30)}</text><line x1="110" y1="280" x2="530" y2="280" stroke="#AAB4B8" strokeWidth="3"/>{[100,165,230].map((h,i)=><rect key={i} x={150+i*125} y={280-h} width="64" height={h} rx="8" fill={i===2?accent:secondary}><animate attributeName="height" values={'0;'+h} dur="1.4s" begin={i*.25+'s'} fill="freeze"/></rect>)}</svg>}
  </div>;
}

export default function TemplateStudio() {
  const [topic,setTopic] = useState('How the human heart works');
  const [selectedId,setSelectedId] = useState('kurzgesagt');
  const selected = useMemo(()=>getTemplateById(selectedId),[selectedId]);
  return <main className="mx-auto max-w-7xl space-y-6 p-4 sm:p-6">
    <header className="rounded-3xl bg-gradient-to-r from-slate-950 via-blue-950 to-slate-900 p-6 text-white sm:p-8">
      <p className="text-xs font-black uppercase tracking-[.25em] text-yellow-300">SBA CREATIVE SYSTEM</p>
      <h1 className="mt-2 text-3xl font-black sm:text-4xl">Template Studio</h1>
      <p className="mt-2 max-w-2xl text-sm leading-6 text-blue-100">Choose the visual language for a lesson or story. Templates shape how information looks; they do not replace the animation engine that produces it.</p>
      <label className="mt-6 block text-xs font-bold uppercase tracking-wider text-blue-100" htmlFor="template-topic">What should the video explain?</label>
      <input id="template-topic" value={topic} onChange={e=>setTopic(e.target.value)} maxLength={140} placeholder="Enter a topic..." className="mt-2 w-full rounded-xl border border-white/20 bg-white/10 px-4 py-3 text-base text-white outline-none placeholder:text-blue-200 focus:border-yellow-300 sm:max-w-2xl"/>
    </header>
    <section className="grid gap-5 xl:grid-cols-[minmax(0,1.25fr)_minmax(320px,.75fr)]">
      <div><div className="mb-3 flex items-center justify-between"><h2 className="text-lg font-black text-slate-900">Choose a visual template</h2><span className="text-xs font-semibold text-slate-500">8 styles · preview gallery</span></div>
        <div className="grid gap-4 sm:grid-cols-2">{TEMPLATE_CATALOG.map(item=><button key={item.id} type="button" onClick={()=>setSelectedId(item.id)} aria-pressed={selectedId===item.id} className={`rounded-2xl border-2 p-2 text-left transition hover:-translate-y-0.5 hover:shadow-lg ${selectedId===item.id?'border-blue-600 bg-blue-50 shadow-md':'border-slate-200 bg-white'}`}>
          <Artwork template={item} topic={topic}/><div className="px-2 pb-2 pt-3"><div className="flex items-center justify-between gap-2"><span className="font-extrabold text-slate-900">{item.name}</span><span className="rounded-full bg-amber-100 px-2 py-1 text-[9px] font-black uppercase text-amber-800">Preview</span></div><p className="mt-1 text-xs leading-5 text-slate-600">{item.description}</p><p className="mt-2 text-[10px] font-bold uppercase tracking-wider text-slate-400">Best for: {item.bestFor}</p></div>
        </button>)}</div>
      </div>
      <aside className="h-fit space-y-4 rounded-3xl border border-slate-200 bg-white p-5 shadow-sm xl:sticky xl:top-5">
        <div><p className="text-xs font-black uppercase tracking-[.2em] text-blue-700">Selected template</p><h2 className="mt-1 text-2xl font-black text-slate-950">{selected.name}</h2><p className="mt-1 text-xs font-semibold text-slate-500">{selected.family}</p></div>
        <Artwork template={selected} topic={topic}/><p className="text-sm leading-6 text-slate-600">{selected.description}</p>
        <div className="rounded-xl bg-slate-50 p-3"><p className="text-xs font-bold text-slate-700">Compatible engine targets</p><p className="mt-1 text-xs text-slate-500">{selected.engineTargets.join(' · ')}</p></div>
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-3"><p className="text-xs font-extrabold text-amber-900">Visual preview available · Production adapter pending</p><p className="mt-1 text-xs leading-5 text-amber-800">This template can be previewed here, but it is not yet enabled for finished-video generation. It will only be enabled after its engine adapter and export path pass tests.</p></div>
        <button type="button" disabled className="w-full cursor-not-allowed rounded-xl bg-slate-200 px-4 py-3 text-sm font-extrabold text-slate-500">Production generation not enabled yet</button>
      </aside>
    </section>
    <p className="rounded-xl bg-blue-50 p-4 text-xs leading-5 text-blue-900">The existing SBA Whiteboard is intentionally not included in this catalogue. It remains a separate established animation engine and is not modified by Template Studio.</p>
  </main>;
}
