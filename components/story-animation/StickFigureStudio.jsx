'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';

const MODES = [
  ['topic','Explain a topic'],['question','Answer a question'],['story','Tell a story'],
  ['script','Animate my script'],['explanation','Teach an explanation'],
];
const DURATIONS=[30,45,60,90,120];
const emptyForm={topic:'',inputMode:'topic',durationSeconds:45,audience:'Nigerian secondary-school students',voiceId:'host_a',knowledgeAssetId:'',resolution:'1080p'};

async function readJson(response){
 const raw=await response.text();
 try{return JSON.parse(raw);}catch{return {error:'Server returned '+response.status+': '+raw.slice(0,180)};}
}

export default function StickFigureStudio(){
 const [form,setForm]=useState(emptyForm),[jobs,setJobs]=useState([]),[job,setJob]=useState(null),[knowledgeAssets,setKnowledgeAssets]=useState([]);
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const updateForm=(key,value)=>setForm(current=>({...current,[key]:value}));
 const loadJobs=useCallback(async()=>{
  try{const response=await fetch('/api/admin/stick-figure',{cache:'no-store'});const data=await readJson(response);if(!response.ok)throw new Error(data.error||'Could not load jobs.');setJobs(data.jobs||[]);setKnowledgeAssets(data.knowledgeAssets||[]);return data.jobs||[];}
  catch(e){setError(e.message);return [];}
 },[]);
 const loadJob=useCallback(async id=>{
  if(!id)return;
  try{const response=await fetch('/api/admin/stick-figure?id='+encodeURIComponent(id),{cache:'no-store'});const data=await readJson(response);if(!response.ok)throw new Error(data.error||'Could not load job.');setJob(data.job);}
  catch(e){setError(e.message);}
 },[]);
 useEffect(()=>{loadJobs();const timer=setInterval(()=>{loadJobs().then(items=>{const id=job?.id||items.find(x=>['queued','processing','awaiting_review'].includes(x.status))?.id;if(id)loadJob(id);});},7000);return()=>clearInterval(timer);},[loadJobs,loadJob,job?.id]);
 const submit=async()=>{
  if(!form.topic.trim())return;
  setBusy(true);setError('');setNotice('');
  try{const response=await fetch('/api/admin/stick-figure',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...form,knowledgeAssetId:form.knowledgeAssetId||null,aspectRatio:'9:16',resolution:form.resolution||'1080p',fps:30,autoPublish:false})});const data=await readJson(response);if(!response.ok)throw new Error(data.error||'Could not queue Stick Figure job.');setJob(data.job);setNotice('Your story has been queued. The worker will prepare the script and visual plan for review.');setForm(emptyForm);await loadJobs();}
  catch(e){setError(e.message);}finally{setBusy(false);}
 };
 const action=async(name)=>{
  if(!job?.id)return;setBusy(true);setError('');setNotice('');
  try{const response=await fetch('/api/admin/stick-figure',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:job.id,action:name})});const data=await readJson(response);if(!response.ok)throw new Error(data.error||'Action failed.');setJob(current=>({...current,...data.job}));setNotice(name==='approve'?'Approved. The renderer will now create the final MP4.':name==='retry'?'Retry queued.':'Cancellation requested.');await loadJobs();await loadJob(job.id);}
  catch(e){setError(e.message);}finally{setBusy(false);}
 };
 const statusColor=job?.status==='completed'?'text-emerald-700':job?.status==='failed'?'text-rose-700':job?.status==='awaiting_review'?'text-blue-700':'text-amber-700';
 const hasPlan=Boolean(job?.scene_plan);
 const previewUrl=useMemo(()=>hasPlan?'/story-animation/stick-figure/preview.html?job='+encodeURIComponent(job.id):null,[job?.id,hasPlan]);
 return <main className="mx-auto max-w-7xl space-y-6 p-4 sm:p-6">
  <header className="rounded-3xl bg-gradient-to-r from-slate-950 via-blue-950 to-slate-900 p-6 text-white sm:p-8">
   <p className="text-xs font-black uppercase tracking-[.24em] text-yellow-300">SBA CHARACTER STORY ENGINE</p>
   <h1 className="mt-2 text-3xl font-black sm:text-4xl">Stick Figure 2D Studio</h1>
   <p className="mt-2 max-w-3xl text-sm leading-6 text-blue-100">Submit a topic, question, story or script. SBA generates the narration and illustrated scenes, lets you review them, then renders and saves the finished narrated MP4.</p>
  </header>
  <section className="grid gap-5 xl:grid-cols-[minmax(320px,.8fr)_minmax(0,1.2fr)]">
   <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5">
    <h2 className="text-lg font-black text-slate-900">Create a new animation</h2>
    <label className="block text-xs font-bold text-slate-600">What should the film be about?</label>
    <textarea value={form.topic} onChange={e=>updateForm('topic',e.target.value)} rows={4} maxLength={12000} placeholder="e.g. What happens inside a cell when it needs energy? For script/story mode, paste your full text here." className="w-full rounded-xl border border-slate-300 px-3 py-3 text-sm outline-none focus:border-blue-600"/>
    <div className="grid gap-3 sm:grid-cols-2">
     <label className="block text-xs font-bold text-slate-600">Creation mode
      <select value={form.inputMode} onChange={e=>updateForm('inputMode',e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-normal">{MODES.map(([value,label])=><option key={value} value={value}>{label}</option>)}</select>
     </label>
     <label className="block text-xs font-bold text-slate-600">Maximum duration
      <select value={form.durationSeconds} onChange={e=>updateForm('durationSeconds',Number(e.target.value))} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-normal">{DURATIONS.map(value=><option key={value} value={value}>{value} seconds</option>)}</select>
     </label>
     <label className="block text-xs font-bold text-slate-600">Output quality
      <select value={form.resolution} onChange={e=>updateForm('resolution',e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-normal"><option value="1080p">1080p · Full HD</option><option value="720p">720p · Faster render</option></select>
     </label>
    </div>
    <label className="block text-xs font-bold text-slate-600">Knowledge Asset (optional)
     <select value={form.knowledgeAssetId} onChange={e=>updateForm('knowledgeAssetId',e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-normal">
      <option value="">Generate from topic only</option>
      {knowledgeAssets.map(asset=><option key={asset.id} value={asset.id}>{asset.keyword} · {asset.subject||'general'}</option>)}
     </select>
    </label>
    <label className="block text-xs font-bold text-slate-600">Audience
     <input value={form.audience} onChange={e=>updateForm('audience',e.target.value)} maxLength={160} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal"/>
    </label>
    <label className="block text-xs font-bold text-slate-600">Narrator voice
     <select value={form.voiceId} onChange={e=>updateForm('voiceId',e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-normal"><option value="host_a">Voice A · Kore</option><option value="host_b">Voice B · Charon</option></select>
    </label>
    <button onClick={submit} disabled={busy||!form.topic.trim()} className="w-full rounded-xl bg-blue-700 px-4 py-3 text-sm font-bold text-white hover:bg-blue-800 disabled:opacity-50">{busy?'Working…':'Generate story and scenes'}</button>
    <p className="text-xs leading-5 text-slate-500">Free-first workflow. No paid video-generation service. Submit topic → generate narration and scenes → review and approve → render MP4 → save to SBA library. Videos are not auto-published.</p>
    {error&&<p className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
    {notice&&<p className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}
    <div className="border-t pt-4">
     <h3 className="mb-2 text-sm font-black text-slate-900">Recent Stick Figure jobs</h3>
     <div className="max-h-64 space-y-1 overflow-y-auto">
      {jobs.length===0&&<p className="text-xs text-slate-400">No jobs yet.</p>}
      {jobs.map(item=><button key={item.id} onClick={()=>loadJob(item.id)} className={'flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-xs hover:bg-slate-50 '+(job?.id===item.id?'bg-blue-50':'')}>
       <span className="min-w-0 truncate font-semibold text-slate-700">{item.title||item.topic}</span><span className="shrink-0 text-slate-500">{item.stage||item.status}</span>
      </button>)}
     </div>
    </div>
   </div>
   <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5">
    <div className="flex flex-wrap items-center justify-between gap-2">
     <div><h2 className="text-lg font-black text-slate-900">Production job · Scene review · Final video</h2><p className="text-xs text-slate-500">{job?job.title||job.topic:'Original Stick Figure sample preview'}</p></div>
     {job&&<span className={'text-xs font-bold uppercase '+statusColor}>{job.status.replace('_',' ')}</span>}
    </div>
    {hasPlan?<div className="mx-auto max-w-[420px] overflow-hidden rounded-2xl bg-slate-950">
     <iframe key={previewUrl} title="Stick Figure generated scene preview" src={previewUrl} className="block w-full border-0" style={{aspectRatio:'9/16',height:'min(72vh,746px)',minHeight:480}}/>
    </div>:<div className="mx-auto flex min-h-[420px] max-w-[420px] flex-col justify-center rounded-2xl border-2 border-dashed border-blue-200 bg-blue-50 p-6 text-center">
     <p className="text-xs font-black uppercase tracking-[.2em] text-blue-700">{job?'Production job in progress':'Ready to create your first film'}</p>
     <h3 className="mt-3 text-xl font-black text-slate-900">{job?(job.stage_message||'The worker is preparing your story and scenes.'):'Your finished video will appear here'}</h3>
     <p className="mt-2 text-sm leading-6 text-slate-600">{job?'When the scene plan is ready, the generated animation will appear here for review. After approval, the worker renders and saves the final MP4.':'Enter a topic on the left and select “Generate story and scenes”. SBA will create the narration and scene plan, then let you approve the job before final rendering.'}</p>
     <ol className="mt-5 space-y-2 text-left text-xs font-semibold text-slate-700">
      <li>1. Submit your topic, question, story or script</li><li>2. Generate narration and illustrated scenes</li><li>3. Review the scenes and approve production</li><li>4. Receive the finished MP4 in this workspace and SBA library</li>
     </ol>
    </div>}
    {job&&<div className="space-y-3">
     <div className="h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-blue-600 transition-all" style={{width:Math.max(0,Math.min(100,Number(job.progress)||0))+'%'}}/></div>
     <p className="text-xs text-slate-500">{job.progress||0}% · {job.stage_message||job.stage||job.status}</p>
     {job.script&&<details className="rounded-xl border p-3"><summary className="cursor-pointer text-sm font-bold">Generated narration · {job.script.wordCount||job.script.narration?.split(/\s+/).length||0} words</summary><p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-slate-700">{job.script.narration}</p>{job.script.factualNotes?.length>0&&<ul className="mt-2 list-disc pl-5 text-xs text-slate-500">{job.script.factualNotes.map((note,i)=><li key={i}>{note}</li>)}</ul>}</details>}
     {job.scene_plan&&<p className="text-xs text-slate-500">{job.scene_plan.scenes?.length||0} scenes · {job.scene_plan.characters?.length||0} reusable characters · {Math.round(job.scene_plan.durationSeconds||0)}s planned</p>}
     {job.status==='awaiting_review'&&<button onClick={()=>action('approve')} disabled={busy} className="w-full rounded-xl bg-emerald-700 px-4 py-3 text-sm font-bold text-white disabled:opacity-50">Approve story and render MP4</button>}
     {job.status==='failed'&&<button onClick={()=>action('retry')} disabled={busy} className="w-full rounded-xl border border-blue-700 px-4 py-3 text-sm font-bold text-blue-700 disabled:opacity-50">Retry failed job</button>}
     {['queued','processing','awaiting_review'].includes(job.status)&&<button onClick={()=>action('cancel')} disabled={busy} className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-600 disabled:opacity-50">Cancel job</button>}
     {job.status==='completed'&&job.video_url&&<div className="space-y-2"><video src={job.video_url} controls playsInline className="w-full rounded-xl bg-black"/><a href={job.video_url} target="_blank" rel="noreferrer" className="text-sm font-semibold text-blue-700 underline">Open final MP4</a></div>}
     {job.error_message&&<p className="rounded-lg bg-rose-50 p-3 text-xs text-rose-700">{job.error_message}</p>}
    </div>}
   </div>
  </section>
 </main>;
}
