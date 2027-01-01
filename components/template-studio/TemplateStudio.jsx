'use client';

import { useEffect, useMemo, useState } from 'react';
import { Player } from '@remotion/player';
import { TemplateStudioVideo } from '@/remotion/template-studio/TemplateStudioVideo';
import { TEMPLATE_CATALOG, getTemplateById, getTemplateVisualAdapter, getTemplateEngineAdapter } from '@/lib/template-studio/catalog.mjs';
import { UPSTREAM_TEMPLATE_SPEC_DEFAULTS } from '@/lib/template-studio/spec-contract.mjs';

const themes = {
  kurzgesagt:['#10172F','#F5F5FF','#45D9CB','#F6B84B'],
  'dan-koe':['#111111','#F6F0E8','#D6A45E','#77716A'],
  breakdown:['#F6F7FA','#17233A','#2876C7','#F1B93C'],
  graph:['#101B2C','#F6F8FC','#40C4A3','#F0B84A'],
  'map-route':['#E9E6D9','#283A3A','#D65B45','#668C78'],
  'low-poly':['#1C2D3B','#FFFFFF','#62B8A8','#E6A65C'],
  minecraft:['#6A9CBA','#FFFFFF','#78B84B','#8A6343'],
  'minimalistic-graphics':['#F3F6F5','#26343A','#27766E','#A9CFC7'],
  anthropic:['#1A2238','#F5F1E8','#E8B15C','#8FA6C8'],
  ps2:['#0D1B2A','#F6F5FF','#F0C75E','#7E9CD3'],
  roblox:['#5B8DEE','#FFFFFF','#2F6BFF','#FFC928'],
  sims:['#77BFA3','#F6F5FF','#57C7A8','#F6D35B'],
  vox:['#E8DFC8','#3A352B','#FFD800','#E0261C'],
};

function Artwork({ template, topic }) {
  const [bg,fg,accent,secondary] = themes[template.id] || themes.kurzgesagt;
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
  const [topic,setTopic] = useState('Untitled visual clip');
  const [selectedId,setSelectedId] = useState('kurzgesagt');
  const [specText,setSpecText] = useState(JSON.stringify(UPSTREAM_TEMPLATE_SPEC_DEFAULTS.kurzgesagt,null,2));
  const [jobs,setJobs] = useState([]);
  const [rendering,setRendering] = useState(false);
  const [renderError,setRenderError] = useState('');
  const [renderNotice,setRenderNotice] = useState('');
  const [videoTopic,setVideoTopic] = useState('');
  const [videoTarget,setVideoTarget] = useState(30);
  const [videoOrientation,setVideoOrientation] = useState('9:16');
  const [videoVoice,setVideoVoice] = useState('host_a');
  const [topicBusy,setTopicBusy] = useState(false);
  const selected = useMemo(()=>getTemplateById(selectedId),[selectedId]);
  const visualAdapter = useMemo(()=>getTemplateVisualAdapter(selectedId),[selectedId]);
  const engineAdapter = useMemo(()=>getTemplateEngineAdapter(selectedId),[selectedId]);
  useEffect(()=>{setSpecText(JSON.stringify(UPSTREAM_TEMPLATE_SPEC_DEFAULTS[selectedId],null,2));setRenderError('');},[selectedId]);
  const refreshJobs = async()=>{try{const r=await fetch('/api/admin/template-studio');const j=await r.json();if(r.ok)setJobs(j.jobs||[]);}catch{}};
  useEffect(()=>{refreshJobs();const timer=setInterval(refreshJobs,10000);return()=>clearInterval(timer);},[]);
  const createRender = async()=>{
    setRendering(true);setRenderError('');setRenderNotice('');
    try{
      const spec=JSON.parse(specText);
      const r=await fetch('/api/admin/template-studio',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({templateId:selectedId,title:topic,spec})});
      const j=await r.json();if(!r.ok)throw new Error(j.error||'Could not queue render.');
      setRenderNotice('Render queued. The original upstream renderer will produce the MP4 in the background.');refreshJobs();
    }catch(error){setRenderError(error.message||'Could not queue render.');}
    finally{setRendering(false);}
  };
  const createTopicVideo = async()=>{
    setTopicBusy(true);setRenderError('');setRenderNotice('');
    try{
      const r=await fetch('/api/admin/template-studio',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({
        action:'create-topic-video', templateId:selectedId, topic:videoTopic,
        targetDurationSeconds:videoTarget, orientation:videoOrientation, voiceId:videoVoice,
      })});
      const j=await r.json();if(!r.ok)throw new Error(j.error||'Could not queue the topic video.');
      setRenderNotice('Topic video queued. The engine will write the script, storyboard the scenes, narrate and render a complete MP4 in the selected template style.');refreshJobs();
    }catch(error){setRenderError(error.message||'Could not queue the topic video.');}
    finally{setTopicBusy(false);}
  };
  const retryRender = async(id)=>{const r=await fetch('/api/admin/template-studio',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({id,action:'retry'})});const j=await r.json();if(!r.ok)setRenderError(j.error||'Retry failed.');else refreshJobs();};
  return <main className="mx-auto max-w-7xl space-y-6 p-4 sm:p-6">
    <header className="rounded-3xl bg-gradient-to-r from-slate-950 via-blue-950 to-slate-900 p-6 text-white sm:p-8">
      <p className="text-xs font-black uppercase tracking-[.25em] text-yellow-300">SBA CREATIVE SYSTEM</p>
      <h1 className="mt-2 text-3xl font-black sm:text-4xl">Template Studio</h1>
      <p className="mt-2 max-w-2xl text-sm leading-6 text-blue-100">Choose the visual language for a lesson or story. Templates shape how information looks; they do not replace the animation engine that produces it.</p>
      <label className="mt-6 block text-xs font-bold uppercase tracking-wider text-blue-100" htmlFor="template-topic">Video title for the SBA library</label>
      <input id="template-topic" value={topic} onChange={e=>setTopic(e.target.value)} maxLength={140} placeholder="Enter a video title..." className="mt-2 w-full rounded-xl border border-white/20 bg-white/10 px-4 py-3 text-base text-white outline-none placeholder:text-blue-200 focus:border-yellow-300 sm:max-w-2xl"/><p className="mt-2 max-w-2xl text-xs text-blue-100">This title labels the saved MP4; it does not rewrite the scene. Edit the original renderer JSON below. Some upstream skills depict specific scenes (planets, a phone teardown, a Shibuya station dog, or a voxel cottage), so only use them when that visual matches the lesson.</p>
    </header>
    <section className="space-y-4 rounded-3xl border-2 border-blue-200 bg-gradient-to-br from-blue-50 to-white p-5 shadow-sm">
      <div><h2 className="text-xl font-black text-slate-950">Topic-to-Video production</h2>
        <p className="mt-1 max-w-3xl text-sm leading-6 text-slate-600">Give the selected template a topic and the engine develops the whole video: it writes the script, splits it into scenes, generates a template spec per scene, narrates each scene, extends each rendered clip to its narration, adds music and validates the final MP4. No manual scene entry.</p></div>
      <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_auto]">
        <input value={videoTopic} onChange={e=>setVideoTopic(e.target.value)} maxLength={280} placeholder='e.g. "How to study effectively for JAMB 2027"' className="w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-base outline-none focus:border-blue-600"/>
        <div className="flex flex-wrap gap-3">
          <select value={videoTarget} onChange={e=>setVideoTarget(Number(e.target.value))} className="rounded-xl border border-slate-300 bg-white px-3 py-3 text-sm" aria-label="Target duration">
            {[15,30,45,60,90,120].map(s=><option key={s} value={s}>{s<60?s+' seconds':(s/60)+' minute'+(s>60?'s':'')}</option>)}
          </select>
          <select value={videoOrientation} onChange={e=>setVideoOrientation(e.target.value)} className="rounded-xl border border-slate-300 bg-white px-3 py-3 text-sm" aria-label="Format">
            <option value="9:16">9:16 (native template)</option><option value="1:1">1:1</option><option value="16:9">16:9 (blurred fill)</option>
          </select>
          <select value={videoVoice} onChange={e=>setVideoVoice(e.target.value)} className="rounded-xl border border-slate-300 bg-white px-3 py-3 text-sm" aria-label="Narration voice">
            <option value="host_a">Ezinne (female)</option><option value="host_b">Abeo (male)</option><option value="host_c">Guy (male)</option><option value="host_d">Jenny (female)</option>
          </select>
          <button type="button" onClick={createTopicVideo} disabled={topicBusy||videoTopic.trim().length<3} className="rounded-xl bg-blue-700 px-5 py-3 text-sm font-extrabold text-white disabled:opacity-50">{topicBusy?'Queueing…':`Produce ${selected.name} video`}</button>
        </div>
      </div>
      {renderNotice&&<p role="status" className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">{renderNotice}</p>}
      {renderError&&<p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">{renderError}</p>}
    </section>
    <section className="grid gap-5 xl:grid-cols-[minmax(0,1.25fr)_minmax(320px,.75fr)]">
      <div><div className="mb-3 flex items-center justify-between"><h2 className="text-lg font-black text-slate-900">Choose a visual template</h2><span className="text-xs font-semibold text-slate-500">{TEMPLATE_CATALOG.length} animated visual templates · live preview gallery</span></div>
        <div className="grid gap-4 sm:grid-cols-2">{TEMPLATE_CATALOG.map(item=><button key={item.id} type="button" onClick={()=>setSelectedId(item.id)} aria-pressed={selectedId===item.id} className={`rounded-2xl border-2 p-2 text-left transition hover:-translate-y-0.5 hover:shadow-lg ${selectedId===item.id?'border-blue-600 bg-blue-50 shadow-md':'border-slate-200 bg-white'}`}>
          <Artwork template={item} topic={topic}/><div className="px-2 pb-2 pt-3"><div className="flex items-center justify-between gap-2"><span className="font-extrabold text-slate-900">{item.name}</span><span className="rounded-full bg-amber-100 px-2 py-1 text-[9px] font-black uppercase text-amber-800">Preview</span></div><p className="mt-1 text-xs leading-5 text-slate-600">{item.description}</p><p className="mt-2 text-[10px] font-bold uppercase tracking-wider text-slate-400">Best for: {item.bestFor}</p></div>
        </button>)}</div>
      </div>
      <aside className="h-fit space-y-4 rounded-3xl border border-slate-200 bg-white p-5 shadow-sm xl:sticky xl:top-5">
        <div><p className="text-xs font-black uppercase tracking-[.2em] text-blue-700">Selected template</p><h2 className="mt-1 text-2xl font-black text-slate-950">{selected.name}</h2><p className="mt-1 text-xs font-semibold text-slate-500">{selected.family}</p></div>
        <div className="overflow-hidden rounded-xl bg-slate-950"><Player component={TemplateStudioVideo} inputProps={{topic,template:selected.id}} durationInFrames={240} fps={30} compositionWidth={1920} compositionHeight={1080} controls loop style={{width:'100%',aspectRatio:'16/9'}}/></div><p className="text-sm leading-6 text-slate-600">{selected.description}</p>
        <div className="rounded-xl bg-slate-50 p-3"><p className="text-xs font-bold text-slate-700">Intended production engine</p><p className="mt-1 text-sm font-extrabold text-slate-900">{engineAdapter.label}</p><p className="mt-1 text-xs text-slate-500">Adapter: {visualAdapter.id} · {visualAdapter.mode} preview</p><p className="mt-1 text-[11px] font-bold uppercase tracking-wide text-amber-700">Original renderer production path</p></div>
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3"><p className="text-xs font-extrabold text-emerald-900">Original upstream renderer connected</p><p className="mt-1 text-xs leading-5 text-emerald-800">Both paths produce real MP4s with the template's own HTML, GSAP and (where required) Three.js renderer — not the gallery preview. Topic-to-Video mode additionally writes the script, narrates every scene and mixes music. The single-clip spec mode renders the visual exactly as configured (silent clip, as the original skill produces).</p></div>
        <button type="button" onClick={()=>document.getElementById('upstream-production')?.scrollIntoView({behavior:'smooth'})} className="w-full rounded-xl bg-blue-700 px-4 py-3 text-sm font-extrabold text-white">Configure & render original MP4</button>
      </aside>
    </section>
    <section id="upstream-production" className="space-y-4 rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
      <div><h2 className="text-xl font-black text-slate-950">Original renderer inputs</h2><p className="mt-1 text-sm text-slate-600">The source skills have different input contracts. Edit the JSON for the selected visual; Graph and Map Route require real data supplied by you rather than invented numbers or routes.</p></div>
      <label className="block text-xs font-bold uppercase tracking-wide text-slate-600" htmlFor="upstream-spec">Renderer spec JSON</label>
      <textarea id="upstream-spec" value={specText} onChange={e=>setSpecText(e.target.value)} spellCheck={false} rows={12} className="w-full rounded-xl border border-slate-300 bg-slate-950 p-4 font-mono text-xs leading-5 text-emerald-100 outline-none focus:border-blue-500"/>
      {renderError&&<p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">{renderError}</p>}
      {renderNotice&&<p role="status" className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">{renderNotice}</p>}
      <div className="flex flex-wrap items-center justify-between gap-2"><span className="text-xs text-slate-500">The finished MP4 is saved as an SBA Social Engine draft.</span><button type="button" onClick={createRender} disabled={rendering||!topic.trim()} className="rounded-xl bg-blue-700 px-5 py-3 text-sm font-extrabold text-white disabled:opacity-50">{rendering?'Queueing…':'Generate video with original renderer'}</button></div>
      <div><h3 className="font-extrabold text-slate-900">Recent renders</h3><div className="mt-2 space-y-2">{jobs.length===0?<p className="rounded-lg bg-slate-50 p-3 text-sm text-slate-500">No upstream MP4 renders yet.</p>:jobs.map(job=><div key={job.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 p-3"><div className="min-w-0"><p className="truncate text-sm font-bold text-slate-900">{job.title}</p><p className="text-xs text-slate-500">{job.template_id}{job.mode==='topic'?' · topic video':''} · {job.stage_message||job.status}{job.total_scenes?` · scene ${job.current_scene||0}/${job.total_scenes}`:''} · {job.duration_seconds?Math.round(job.duration_seconds)+'s':'duration pending'}</p>{job.error_message&&<p className="mt-1 text-xs text-red-700">{job.error_message}</p>}</div><div className="flex gap-2">{job.video_url&&<a href={job.video_url} target="_blank" rel="noreferrer" className="rounded-lg bg-emerald-100 px-3 py-2 text-xs font-bold text-emerald-800">Open MP4</a>}{job.status==='failed'&&<button type="button" onClick={()=>retryRender(job.id)} className="rounded-lg bg-amber-100 px-3 py-2 text-xs font-bold text-amber-800">Retry</button>}<span className="rounded-full bg-slate-100 px-3 py-2 text-xs font-bold text-slate-700">{job.status}</span></div></div>)}</div></div>
    </section>
    <p className="rounded-xl bg-blue-50 p-4 text-xs leading-5 text-blue-900">The existing SBA Whiteboard is intentionally not included in this catalogue. It remains a separate established animation engine and is not modified by Template Studio.</p>
  </main>;
}
