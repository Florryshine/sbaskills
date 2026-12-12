'use client';

import { useEffect, useMemo, useState } from 'react';
import { Player } from '@remotion/player';
import { TemplateStudioVideo } from '@/remotion/template-studio/TemplateStudioVideo';
import { TEMPLATE_CATALOG, getTemplateById, getTemplateVisualAdapter, getTemplateEngineAdapter } from '@/lib/template-studio/catalog.mjs';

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

const SAMPLE_SPECS = {
  kurzgesagt: { lines: ['Could every planet fit', 'between Earth and the Moon?', 'At its farthest, yes.'], tag: 'They all fit' },
  'dan-koe': { lines: ['one small choice.', 'changes everything.'], depth: 9, seed: 5, light: false },
  breakdown: { title: 'The human heart', subtitle: 'Inside the heart', labels: [['Aorta','main artery'],['Pulmonary artery','to lungs'],['Left atrium','receives oxygen'],['Left ventricle','pumps blood'],['Right atrium','receives blood'],['Right ventricle','to lungs']], accent: '#F08A5D' },
  graph: { label: 'Population growth', values: [12,18,25,41,58], labels: ['2018','2020','2022','2024','2026'], final: 58, suffix: '%' },
  'map-route': { destination: 'Lagos', minutes: 25, distance: 12, unit: 'km', places: ['Ikeja','Maryland','Anthony','Oshodi','Lagos'], accent: '#2f7cf6', seed: 7 },
  'low-poly': { lines: ['a journey begins', 'with one step'], sign: 'LAGOS', prev: 'IKEJA', next: 'YABA', snow: false },
  minecraft: { lines: ['build your future', 'block by block'] },
  'minimalistic-graphics': { lines: ['every step feels small.', 'until you look back.'], steps: 5, light: false },
};

function Artwork({ template, topic }) {
  const [bg,fg,accent,secondary] = themes[template.id];
  const label = (topic.trim() || 'YOUR TOPIC').slice(0,32).toUpperCase();
  return <div className="relative aspect-video w-full overflow-hidden rounded-xl" style={{background:bg,color:fg}}>
    <div className="absolute left-3 top-2 z-10 text-[9px] font-black uppercase tracking-[.2em] opacity-70">{template.name}</div>
    {template.id === 'kurzgesagt' && <svg viewBox="0 0 640 360" className="h-full w-full"><circle cx="210" cy="190" r="135" fill="none" stroke="#8276D8" strokeWidth="3"/><circle cx="210" cy="190" r="88" fill="none" stroke="#8276D8" strokeWidth="3"/><circle cx="210" cy="190" r="48" fill={secondary}/><circle cx="210" cy="190" r="25" fill="#FF6B67"/><circle cx="340" cy="190" r="13" fill={accent}><animate attributeName="cx" values="340;80;340" dur="4s" repeatCount="indefinite"/></circle><text x="380" y="165" fill="white" fontSize="22" fontWeight="bold">{label.slice(0,18)}</text><text x="380" y="195" fill="#B9C2F4" fontSize="13">A universe of ideas</text></svg>}
    {template.id === 'dan-koe' && <svg viewBox="0 0 640 360" className="h-full w-full"><text x="320" y="42" textAnchor="middle" fill="white" fontSize="19">{label.slice(0,28).toLowerCase()}</text><g stroke="white" strokeWidth="2" fill="none" opacity=".9"><path d="M320 310 L320 230 L230 170 L165 110 M320 230 L410 170 L475 110 M230 170 L205 120 L165 88 M230 170 L260 115 L285 80 M410 170 L380 115 L355 80 M410 170 L435 120 L475 88 M320 230 L320 145 L320 75"/><path d="M165 110 L135 75 M165 110 L190 65 M285 80 L270 45 M285 80 L305 42 M355 80 L335 42 M355 80 L375 45 M475 110 L450 65 M475 110 L505 75"/></g><circle cx="320" cy="310" r="6" fill="white"><animate attributeName="r" values="5;10;5" dur="1.5s" repeatCount="indefinite"/></circle><circle cx="320" cy="75" r="18" fill="none" stroke="white" opacity=".6"><animate attributeName="r" values="12;34" dur="2s" repeatCount="indefinite"/></circle></svg>}
    {template.id === 'breakdown' && <svg viewBox="0 0 640 360" className="h-full w-full"><text x="32" y="42" fill={fg} fontSize="18" fontWeight="bold">{label.slice(0,26)} / EXPLODED VIEW</text>{[0,1,2,3,4,5].map((n)=><g key={n} transform={'translate(160 '+(70+n*38)+')'}><rect x="0" y="0" width="150" height="22" rx="5" fill={['#E6E9EF','#AEB8C6','#64748B','#334155','#E7B45B','#CBD5E1'][n]} stroke="#64748B" strokeWidth="2"><animate attributeName="x" values="-30;0" dur="1s" begin={n*.12+'s'} fill="freeze"/></rect><path d="M155 11 H220" stroke={fg} strokeWidth="1.5"/><text x="230" y="15" fill={fg} fontSize="12">{['01 Glass','02 Screen','03 Frame','04 Board','05 Battery','06 Back'][n]}</text></g>)}</svg>}
    {template.id === 'graph' && <svg viewBox="0 0 640 360" className="h-full w-full"><text x="65" y="55" fill="white" fontSize="20" fontWeight="bold">{label.slice(0,28)}</text>{[100,160,220,280].map(y=><line key={y} x1="65" y1={y} x2="570" y2={y} stroke="white" opacity=".14"/>)}<path d="M80 275 L190 235 L290 250 L390 150 L520 78" fill="none" stroke={accent} strokeWidth="8" strokeLinecap="round" strokeLinejoin="round" strokeDasharray="650"><animate attributeName="stroke-dashoffset" from="650" to="0" dur="2s" fill="freeze"/></path>{[[80,275],[190,235],[290,250],[390,150],[520,78]].map(([x,y],i)=><circle key={i} cx={x} cy={y} r="8" fill={secondary}/>)}</svg>}
    {template.id === 'map-route' && <svg viewBox="0 0 640 360" className="h-full w-full"><path d="M0 85 Q110 30 200 110 T390 90 T640 140 M-20 260 Q120 190 230 260 T430 235 T660 290 M130 -20 Q160 90 125 180 T170 380 M430 -20 Q390 90 455 180 T420 380" fill="none" stroke="#A8B5A0" strokeWidth="20" opacity=".5"/><path d="M105 260 Q180 200 240 210 T370 125 T520 95" fill="none" stroke={accent} strokeWidth="6" strokeDasharray="10 9"><animate attributeName="stroke-dashoffset" from="180" to="0" dur="4s" repeatCount="indefinite"/></path>{[[105,260],[240,210],[370,125],[520,95]].map(([x,y],i)=><circle key={i} cx={x} cy={y} r="12" fill={accent}/>) }<text x="30" y="42" fill={fg} fontSize="18" fontWeight="bold">{label.slice(0,30)}</text></svg>}
    {template.id === 'low-poly' && <svg viewBox="0 0 640 360" className="h-full w-full"><rect y="235" width="640" height="125" fill="#202A35"/><rect y="225" width="640" height="12" fill="#E9C85B"/><path d="M0 90 H640 M0 115 H640" stroke="#56616D" strokeWidth="3"/><rect x="80" y="80" width="480" height="12" fill="#8A9299"/><g transform="translate(300 178)"><polygon points="-38,25 0,-20 38,25" fill="#D7C6A3"/><polygon points="-38,25 0,65 38,25" fill="#9B8A70"/><circle cx="0" cy="-28" r="17" fill="#E8D9B7"/><path d="M-18 55 L-35 95 M18 55 L35 95" stroke="#D7C6A3" strokeWidth="10"/></g><rect x="-30" y="125" width="190" height="65" fill="#A8B1B8"><animate attributeName="x" values="-220;700" dur="4s" repeatCount="indefinite"/></rect><text x="320" y="42" textAnchor="middle" fill="white" fontSize="16">{label.slice(0,28)}</text></svg>}
    {template.id === 'minecraft' && <svg viewBox="0 0 640 360" className="h-full w-full"><rect y="270" width="640" height="90" fill="#805B3B"/><rect y="250" width="640" height="28" fill="#6BA347"/><g stroke="#4C7B32" strokeWidth="3"><rect x="205" y="150" width="220" height="110" fill="#B77A4A"/><polygon points="185,150 315,65 445,150" fill="#9D4435"/><rect x="285" y="185" width="48" height="75" fill="#65452F"/><rect x="230" y="175" width="42" height="40" fill="#A9D8E8"/><rect x="355" y="175" width="42" height="40" fill="#A9D8E8"/></g>{Array.from({length:7},(_,i)=><rect key={i} x={205+i*32} y="260" width="32" height="18" fill="#6BA347"><animate attributeName="y" values="-40;260" dur="1.2s" begin={i*.15+'s'} fill="freeze"/></rect>) }<text x="320" y="42" textAnchor="middle" fill="white" fontSize="18" fontWeight="bold">{label.slice(0,30)}</text></svg>}
    {template.id === 'minimalistic-graphics' && <svg viewBox="0 0 640 360" className="h-full w-full"><text x="320" y="42" textAnchor="middle" fill={fg} fontSize="18">{label.slice(0,30).toLowerCase()}</text>{[0,1,2,3,4].map((n)=><rect key={n} x={110+n*70} y={280-n*36} width="66" height="8" fill="none" stroke={fg} strokeWidth="2"/>)}<circle cx="115" cy="270" r="8" fill={fg}><animate attributeName="cx" values="115;185;255;325;395;465" dur="3s" repeatCount="indefinite"/><animate attributeName="cy" values="270;234;198;162;126;90" dur="3s" repeatCount="indefinite"/></circle><circle cx="465" cy="90" r="28" fill="none" stroke={accent} strokeWidth="2" strokeDasharray="8 5"><animateTransform attributeName="transform" type="rotate" from="0 465 90" to="360 465 90" dur="4s" repeatCount="indefinite"/></circle></svg>}
  </div>;
}

export default function TemplateStudio() {
  const [topic,setTopic] = useState('How the human heart works');
  const [selectedId,setSelectedId] = useState('kurzgesagt');
  const [specJson,setSpecJson] = useState(JSON.stringify(SAMPLE_SPECS.kurzgesagt,null,2));
  const [renderJob,setRenderJob] = useState(null);
  const [renderError,setRenderError] = useState('');
  const [submitting,setSubmitting] = useState(false);
  const selected = useMemo(()=>getTemplateById(selectedId),[selectedId]);
  const visualAdapter = useMemo(()=>getTemplateVisualAdapter(selectedId),[selectedId]);
  const engineAdapter = useMemo(()=>getTemplateEngineAdapter(selectedId),[selectedId]);

  useEffect(() => {
    if (!renderJob?.id || !['queued','processing'].includes(renderJob.status)) return;
    let active = true;
    const timer = setTimeout(async () => {
      try {
        const response = await fetch(`/api/admin/template-studio/render?id=${encodeURIComponent(renderJob.id)}`);
        const payload = await response.json();
        if (active && response.ok && payload.job) setRenderJob(payload.job);
        else if (active && !response.ok) setRenderError(payload.error || 'Could not refresh render status.');
      } catch (error) {
        if (active) setRenderError(error.message || 'Could not refresh render status.');
      }
    }, 5000);
    return () => { active = false; clearTimeout(timer); };
  }, [renderJob]);

  async function queueRender() {
    setSubmitting(true); setRenderError(''); setRenderJob(null);
    try {
      const spec = JSON.parse(specJson);
      const cleanTopic = topic.trim();
      // Apply the topic only to the original renderer's visible text fields;
      // structured facts (e.g. chart values and map distances) remain user-supplied.
      if (cleanTopic) {
        if (selectedId === 'kurzgesagt') spec.lines = [cleanTopic.slice(0, 32), 'explained visually', 'Here is what matters.'];
        if (selectedId === 'dan-koe') spec.lines = [cleanTopic.slice(0, 34), 'one step at a time'];
        if (selectedId === 'breakdown') { spec.title = cleanTopic.slice(0, 40); spec.subtitle = 'How it works'; }
        if (selectedId === 'graph') spec.label = cleanTopic.slice(0, 60);
        if (selectedId === 'low-poly') spec.lines = [cleanTopic.slice(0, 28), 'one step at a time'];
        if (selectedId === 'minecraft') spec.lines = [cleanTopic.slice(0, 17), 'build it'];
        if (selectedId === 'minimalistic-graphics') spec.lines = [cleanTopic.slice(0, 34), 'one step at a time'];
      }
      const response = await fetch('/api/admin/template-studio/render', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ templateId: selectedId, title: topic.trim() || selected.name, spec }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'Could not queue the render.');
      setRenderJob(payload.job);
    } catch (error) {
      setRenderError(error.message || 'Invalid render spec.');
    } finally {
      setSubmitting(false);
    }
  }

  function selectTemplate(id) {
    setSelectedId(id);
    setSpecJson(JSON.stringify(SAMPLE_SPECS[id], null, 2));
    setRenderJob(null); setRenderError('');
  }

  return <main className="mx-auto max-w-7xl space-y-6 p-4 sm:p-6">
    <header className="rounded-3xl bg-gradient-to-r from-slate-950 via-blue-950 to-slate-900 p-6 text-white sm:p-8">
      <p className="text-xs font-black uppercase tracking-[.25em] text-yellow-300">SBA CREATIVE SYSTEM</p>
      <h1 className="mt-2 text-3xl font-black sm:text-4xl">Template Studio</h1>
      <p className="mt-2 max-w-2xl text-sm leading-6 text-blue-100">Choose the visual language for a lesson or story. Templates shape how information looks; they do not replace the animation engine that produces it.</p>
      <label className="mt-6 block text-xs font-bold uppercase tracking-wider text-blue-100" htmlFor="template-topic">What should the video explain?</label>
      <input id="template-topic" value={topic} onChange={e=>setTopic(e.target.value)} maxLength={140} placeholder="Enter a topic..." className="mt-2 w-full rounded-xl border border-white/20 bg-white/10 px-4 py-3 text-base text-white outline-none placeholder:text-blue-200 focus:border-yellow-300 sm:max-w-2xl"/>
    </header>
    <section className="grid gap-5 xl:grid-cols-[minmax(0,1.25fr)_minmax(320px,.75fr)]">
      <div><div className="mb-3 flex items-center justify-between"><h2 className="text-lg font-black text-slate-900">Choose a visual template</h2><span className="text-xs font-semibold text-slate-500">8 animated visual templates · live preview gallery</span></div>
        <div className="grid gap-4 sm:grid-cols-2">{TEMPLATE_CATALOG.map(item=><button key={item.id} type="button" onClick={()=>selectTemplate(item.id)} aria-pressed={selectedId===item.id} className={`rounded-2xl border-2 p-2 text-left transition hover:-translate-y-0.5 hover:shadow-lg ${selectedId===item.id?'border-blue-600 bg-blue-50 shadow-md':'border-slate-200 bg-white'}`}>
          <Artwork template={item} topic={topic}/><div className="px-2 pb-2 pt-3"><div className="flex items-center justify-between gap-2"><span className="font-extrabold text-slate-900">{item.name}</span><span className="rounded-full bg-emerald-100 px-2 py-1 text-[9px] font-black uppercase text-emerald-800">Original render</span></div><p className="mt-1 text-xs leading-5 text-slate-600">{item.description}</p><p className="mt-2 text-[10px] font-bold uppercase tracking-wider text-slate-400">Best for: {item.bestFor}</p></div>
        </button>)}</div>
      </div>
      <aside className="h-fit space-y-4 rounded-3xl border border-slate-200 bg-white p-5 shadow-sm xl:sticky xl:top-5">
        <div><p className="text-xs font-black uppercase tracking-[.2em] text-blue-700">Selected template</p><h2 className="mt-1 text-2xl font-black text-slate-950">{selected.name}</h2><p className="mt-1 text-xs font-semibold text-slate-500">{selected.family}</p></div>
        <div className="overflow-hidden rounded-xl bg-slate-950"><Player component={TemplateStudioVideo} inputProps={{topic,template:selected.id}} durationInFrames={240} fps={30} compositionWidth={1920} compositionHeight={1080} controls loop style={{width:'100%',aspectRatio:'16/9'}}/></div><p className="text-sm leading-6 text-slate-600">{selected.description}</p>
        <div className="rounded-xl bg-slate-50 p-3"><p className="text-xs font-bold text-slate-700">Intended production engine</p><p className="mt-1 text-sm font-extrabold text-slate-900">{engineAdapter.label}</p><p className="mt-1 text-xs text-slate-500">Adapter: {visualAdapter.id} · {visualAdapter.mode} preview</p><p className="mt-1 text-[11px] font-bold uppercase tracking-wide text-amber-700">Original renderer connected</p></div>
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-3"><p className="text-xs font-extrabold text-amber-900">Original MP4 rendering enabled</p><p className="mt-1 text-xs leading-5 text-amber-800">The selected style now runs its original upstream builder through SBA's durable render queue and shared video storage. The JSON spec below controls the original composition. Narration and automatic topic-to-spec generation are separate follow-up capabilities.</p></div>
        <div className="space-y-2">
          <label htmlFor="upstream-render-spec" className="block text-xs font-extrabold uppercase tracking-wide text-slate-700">Original renderer spec (JSON)</label>
          <textarea id="upstream-render-spec" value={specJson} onChange={e=>setSpecJson(e.target.value)} spellCheck={false} rows={11} className="w-full rounded-xl border border-slate-300 bg-slate-950 p-3 font-mono text-xs leading-5 text-green-200 outline-none focus:border-blue-500" />
          <p className="text-[11px] leading-5 text-slate-500">The topic is inserted into the original renderer's text fields where supported. Edit the JSON for style-specific details. Graph numbers and map distances are demonstration inputs—replace them with verified values before rendering.</p>
          <button type="button" onClick={queueRender} disabled={submitting || (renderJob && ['queued','processing'].includes(renderJob.status))} className="w-full rounded-xl bg-blue-700 px-4 py-3 text-sm font-extrabold text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:bg-slate-400">{submitting ? 'Queueing render…' : renderJob?.status === 'queued' || renderJob?.status === 'processing' ? 'Original renderer working…' : 'Generate actual MP4 with original renderer'}</button>
          {renderError && <p role="alert" className="rounded-lg bg-red-50 p-3 text-xs font-semibold text-red-700">{renderError}</p>}
          {renderJob && <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs">
            <p className="font-extrabold text-slate-900">Render status: {renderJob.status}</p>
            <p className="mt-1 text-slate-600">{renderJob.stage_message || renderJob.error_message || 'Waiting for worker…'}</p>
            {renderJob.video_url && <><video controls playsInline className="mt-3 w-full rounded-lg" src={renderJob.video_url} /><a className="mt-2 inline-block font-bold text-blue-700 underline" href={renderJob.video_url} target="_blank" rel="noreferrer">Open rendered MP4</a></>}
            {renderJob.error_message && <p className="mt-2 text-red-700">{renderJob.error_message}</p>}
          </div>}
        </div>
      </aside>
    </section>
    <p className="rounded-xl bg-blue-50 p-4 text-xs leading-5 text-blue-900">The existing SBA Whiteboard is intentionally not included in this catalogue. It remains a separate established animation engine and is not modified by Template Studio.</p>
  </main>;
}
