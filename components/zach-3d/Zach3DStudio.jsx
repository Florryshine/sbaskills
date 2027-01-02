'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

const DURATIONS = [30, 45, 60, 90, 120, 180, 300, 480];
const VOICES = [['host_b', 'Male narrator'], ['host_a', 'Female narrator']];
const initialForm = {
  topic: '', inputMode: 'topic', durationSeconds: 60, aspectRatio: '9:16', resolution: '1080p',
  fps: 30, voiceId: 'host_b', visualStyle: 'cinematic', speechRateWpm: 150,
  audience: 'general audience', productionMode: false, renderProfile: 'fast',
};
const label = value => String(value || '').replaceAll('_', ' ').replaceAll('-', ' ');

export default function Zach3DStudio() {
  const [form, setForm] = useState(initialForm);
  const [jobs, setJobs] = useState([]);
  const [workers, setWorkers] = useState([]);
  const [selectedId, setSelectedId] = useState('');
  const [selected, setSelected] = useState(null);
  const [scriptText, setScriptText] = useState('');
  const [planText, setPlanText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const loadedReviewFor = useRef('');

  const workerOnline = workers.some(worker =>
    Date.now() - new Date(worker.last_seen_at).getTime() < 90_000);

  const loadJobs = useCallback(async () => {
    const response = await fetch('/api/admin/zach-3d/jobs', { cache: 'no-store' });
    const body = await response.json();
    if (!response.ok) throw new Error(body.error || 'Could not load Zach jobs.');
    setJobs(body.jobs || []);
    setWorkers(body.workers || []);
    if (!selectedId && body.jobs?.length) setSelectedId(body.jobs[0].id);
  }, [selectedId]);

  const loadJob = useCallback(async id => {
    if (!id) return;
    const response = await fetch('/api/admin/zach-3d/jobs?id=' + encodeURIComponent(id), { cache: 'no-store' });
    const body = await response.json();
    if (!response.ok) throw new Error(body.error || 'Could not load this Zach job.');
    setSelected(body.job);
    if (body.job.status === 'awaiting_review' && loadedReviewFor.current !== id) {
      setScriptText(JSON.stringify(body.job.script, null, 2));
      setPlanText(JSON.stringify(body.job.scene_plan, null, 2));
      loadedReviewFor.current = id;
    }
  }, []);

  useEffect(() => {
    loadJobs().catch(e => setError(e.message));
    const timer = setInterval(() => {
      loadJobs().catch(e => setError(e.message));
      if (selectedId) loadJob(selectedId).catch(e => setError(e.message));
    }, 5000);
    return () => clearInterval(timer);
  }, [loadJobs, loadJob, selectedId]);

  useEffect(() => {
    if (selectedId) loadJob(selectedId).catch(e => setError(e.message));
    else setSelected(null);
  }, [selectedId, loadJob]);

  async function createJob(event) {
    event.preventDefault();
    setBusy(true); setError(''); setNotice('');
    try {
      const response = await fetch('/api/admin/zach-3d/jobs', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...form, idempotencyKey: crypto.randomUUID() }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || 'Could not queue Zach generation.');
      loadedReviewFor.current = '';
      setSelectedId(body.job.id);
      setNotice('Topic accepted. The original Zach engine will prepare a script and scene plan for review.');
      await loadJobs();
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }

  async function jobAction(action) {
    if (!selectedId) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const payload = { action };
      if (action === 'approve') {
        payload.script = JSON.parse(scriptText);
        payload.scenePlan = JSON.parse(planText);
      }
      const response = await fetch('/api/admin/zach-3d/jobs/' + encodeURIComponent(selectedId), {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || 'Could not update the Zach job.');
      setNotice(action === 'approve' ? 'Approved. The renderer worker will now create the MP4.' : action === 'retry' ? 'Job queued for retry.' : 'Cancellation requested.');
      await loadJobs(); await loadJob(selectedId);
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }

  const statusColor = status => ({
    completed: 'bg-emerald-100 text-emerald-800',
    failed: 'bg-rose-100 text-rose-800',
    awaiting_review: 'bg-amber-100 text-amber-900',
    processing: 'bg-blue-100 text-blue-800',
    queued: 'bg-slate-100 text-slate-700',
    cancelled: 'bg-slate-200 text-slate-600',
  }[status] || 'bg-slate-100 text-slate-700');

  return <main className="mx-auto max-w-7xl space-y-6 p-4 md:p-7">
    <header className="rounded-3xl bg-slate-950 p-6 text-white shadow-xl md:p-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs font-black uppercase tracking-[.24em] text-sky-300">Original Three.js production engine</p>
          <h1 className="mt-2 text-3xl font-black md:text-4xl">Zach 3D Films</h1>
          <p className="mt-3 max-w-3xl text-sm leading-6 text-slate-300">Turn a topic, story or scientific idea into a directed stylised 3D film. The original procedural human rigs, props, camera choreography and Playwright renderer produce the final MP4.</p>
        </div>
        <span className="rounded-full border border-sky-300/30 bg-sky-300/10 px-4 py-2 text-xs font-bold text-sky-200">TOPIC → SCRIPT → SCENES → MP4</span>
      </div>
      <div className={`mt-4 flex flex-wrap items-center gap-2 rounded-2xl border px-4 py-3 text-xs font-bold ${workerOnline ? 'border-emerald-400/30 bg-emerald-400/10 text-emerald-200' : 'border-amber-400/30 bg-amber-400/10 text-amber-200'}`}>
        <span className={`h-2.5 w-2.5 rounded-full ${workerOnline ? 'bg-emerald-400' : 'bg-amber-400'}`} />
        {workerOnline
          ? 'Renderer worker online — queued jobs are being processed.'
          : 'No renderer worker has reported in the last 90s. Jobs still run on the scheduled poll (every ~5 minutes); if jobs stay queued much longer, check the Zach 3D render worker workflow.'}
      </div>
    </header>

    {error && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm font-medium text-rose-800">{error}</div>}
    {notice && <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm font-medium text-emerald-800">{notice}</div>}

    <section className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(320px,.7fr)]">
      <form onSubmit={createJob} className="space-y-5 rounded-3xl border border-slate-200 bg-white p-5 shadow-sm md:p-6">
        <div>
          <h2 className="text-xl font-black text-slate-900">Create a new 3D film</h2>
          <p className="mt-1 text-sm text-slate-500">Start with a topic, question, supplied script or story.</p>
        </div>
        <label className="block text-sm font-bold text-slate-700">Input type
          <select value={form.inputMode} onChange={e => setForm({ ...form, inputMode: e.target.value })} className="mt-2 w-full rounded-xl border border-slate-300 p-3 text-sm text-slate-900">
            <option value="topic">Topic</option><option value="question">Question</option><option value="story">Detailed story</option><option value="script">Supplied script</option><option value="explanation">Educational explanation</option>
          </select>
        </label>
        <label className="block text-sm font-bold text-slate-700">Topic, question or supplied content
          <textarea required minLength={8} maxLength={12000} rows={5} value={form.topic} onChange={e => setForm({ ...form, topic: e.target.value })} placeholder="What would happen if a human suddenly became ten times stronger? Or paste your story, script or educational explanation." className="mt-2 w-full rounded-xl border border-slate-300 p-3 text-sm font-normal text-slate-900 outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-100" />
        </label>
        <div className="rounded-xl border border-sky-200 bg-sky-50 p-4">
          <label className="flex items-start gap-3 text-sm font-bold text-slate-800"><input type="checkbox" checked={form.productionMode} onChange={e => setForm({ ...form, productionMode: e.target.checked })} className="mt-1 h-4 w-4" /><span>Enable Zach 3D v2 production engine<span className="mt-1 block text-xs font-normal leading-5 text-slate-600">Experimental, opt-in. Uses topic-aware direction, registered procedural assets and dedicated environments. Requires the worker environment flag to be enabled.</span></span></label>
          {form.productionMode && <label className="mt-3 block text-sm font-bold text-slate-700">Render profile<select value={form.renderProfile} onChange={e => setForm({ ...form, renderProfile: e.target.value })} className="mt-2 w-full rounded-xl border border-slate-300 p-3 text-sm text-slate-900"><option value="fast">Fast (default)</option><option value="standard">Standard quality (slower)</option></select></label>}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm font-bold text-slate-700">Maximum duration
            <select value={form.durationSeconds} onChange={e => setForm({ ...form, durationSeconds: Number(e.target.value) })} className="mt-2 w-full rounded-xl border border-slate-300 p-3 text-sm text-slate-900">
              {DURATIONS.map(seconds => <option key={seconds} value={seconds}>{seconds < 60 ? seconds + ' seconds' : seconds / 60 + ' minutes'}</option>)}
            </select>
          </label>
          <label className="text-sm font-bold text-slate-700">Narration voice
            <select value={form.voiceId} onChange={e => setForm({ ...form, voiceId: e.target.value })} className="mt-2 w-full rounded-xl border border-slate-300 p-3 text-sm text-slate-900">
              {VOICES.map(([value, name]) => <option key={value} value={value}>{name}</option>)}
            </select>
          </label>
          <label className="text-sm font-bold text-slate-700">Aspect ratio
            <select value={form.aspectRatio} onChange={e => setForm({ ...form, aspectRatio: e.target.value })} className="mt-2 w-full rounded-xl border border-slate-300 p-3 text-sm text-slate-900">
              <option value="9:16">9:16 vertical</option><option value="16:9">16:9 landscape</option><option value="1:1">1:1 square</option>
            </select>
          </label>
          <label className="text-sm font-bold text-slate-700">Resolution
            <select value={form.resolution} onChange={e => setForm({ ...form, resolution: e.target.value })} className="mt-2 w-full rounded-xl border border-slate-300 p-3 text-sm text-slate-900">
              <option value="720p">720p</option><option value="1080p">1080p</option>
            </select>
          </label>
          <label className="text-sm font-bold text-slate-700">Frame rate
            <select value={form.fps} onChange={e => setForm({ ...form, fps: Number(e.target.value) })} className="mt-2 w-full rounded-xl border border-slate-300 p-3 text-sm text-slate-900">
              <option value={24}>24 FPS</option><option value={30}>30 FPS</option><option value={60}>60 FPS</option>
            </select>
          </label>
          <label className="text-sm font-bold text-slate-700">Visual mood
            <select value={form.visualStyle} onChange={e => setForm({ ...form, visualStyle: e.target.value })} className="mt-2 w-full rounded-xl border border-slate-300 p-3 text-sm text-slate-900">
              <option value="cinematic">Cinematic</option><option value="bright">Bright and colourful</option><option value="dramatic">Dramatic contrast</option><option value="clean">Clean educational</option>
            </select>
          </label>
          <label className="text-sm font-bold text-slate-700">Audience
            <select value={form.audience} onChange={e => setForm({ ...form, audience: e.target.value })} className="mt-2 w-full rounded-xl border border-slate-300 p-3 text-sm text-slate-900">
              <option value="general audience">General audience</option><option value="secondary school students">Secondary school students</option><option value="JAMB candidates">JAMB candidates</option><option value="young adults">Young adults</option>
            </select>
          </label>
        </div>
        <button disabled={busy || !form.topic.trim()} className="w-full rounded-xl bg-blue-700 px-5 py-3.5 text-sm font-black text-white shadow-lg shadow-blue-900/10 hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50">{busy ? 'Working…' : 'Generate script and scene plan'}</button>
        <p className="text-xs leading-5 text-slate-500">The first stage prepares a script and visual plan for your approval. Rendering starts only after you approve them.</p>
      </form>

      <aside className="space-y-4 rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex items-center justify-between gap-3"><h2 className="text-lg font-black text-slate-900">Recent generations</h2><span className="text-xs font-semibold text-slate-400">{jobs.length} jobs</span></div>
        {jobs.length === 0 ? <p className="rounded-xl bg-slate-50 p-5 text-sm text-slate-500">Your Zach 3D generations will appear here.</p> :
          <div className="max-h-[620px] space-y-2 overflow-auto">
            {jobs.map(job => <button key={job.id} onClick={() => { loadedReviewFor.current = ''; setSelectedId(job.id); }} className={'w-full rounded-xl border p-3 text-left transition ' + (selectedId === job.id ? 'border-blue-500 bg-blue-50' : 'border-slate-200 hover:bg-slate-50')}>
              <div className="flex items-center justify-between gap-2"><span className="line-clamp-1 text-sm font-bold text-slate-800">{job.topic}</span><span className={'shrink-0 rounded-full px-2 py-1 text-[10px] font-black uppercase ' + statusColor(job.status)}>{label(job.status)}</span></div>
              <div className="mt-2 flex items-center justify-between text-xs text-slate-500"><span>{label(job.stage)}</span><span>{job.progress || 0}%</span></div>
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-blue-600" style={{ width: (job.progress || 0) + '%' }} /></div>
            </button>)}
          </div>}
      </aside>
    </section>

    {selected && <section className="space-y-5 rounded-3xl border border-slate-200 bg-white p-5 shadow-sm md:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><p className="text-xs font-black uppercase tracking-widest text-slate-400">Selected production job</p><h2 className="mt-1 text-xl font-black text-slate-900">{selected.topic}</h2><p className="mt-1 text-sm text-slate-500">{selected.stage_message || label(selected.stage)}</p></div>
        <span className={'rounded-full px-3 py-2 text-xs font-black uppercase ' + statusColor(selected.status)}>{label(selected.status)}</span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-blue-600 transition-all" style={{ width: (selected.progress || 0) + '%' }} /></div>
      {selected.status === 'awaiting_review' && <div className="space-y-4">
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">Review the narration and structured visual plan. You can adjust visual details before approving. If you change narration, its scene narration must also match exactly.</div>
        <label className="block text-sm font-black text-slate-800">Narration script (JSON)
          <textarea value={scriptText} onChange={e => setScriptText(e.target.value)} spellCheck={false} className="mt-2 h-72 w-full rounded-xl border border-slate-300 bg-slate-950 p-3 font-mono text-xs leading-5 text-emerald-100" />
        </label>
        <label className="block text-sm font-black text-slate-800">Scene plan (JSON)
          <textarea value={planText} onChange={e => setPlanText(e.target.value)} spellCheck={false} className="mt-2 h-[440px] w-full rounded-xl border border-slate-300 bg-slate-950 p-3 font-mono text-xs leading-5 text-sky-100" />
        </label>
        <div className="flex flex-wrap gap-3">
          <button disabled={busy} onClick={() => jobAction('approve')} className="rounded-xl bg-emerald-700 px-5 py-3 text-sm font-black text-white hover:bg-emerald-800 disabled:opacity-50">Approve and render MP4</button>
          <button disabled={busy} onClick={() => jobAction('cancel')} className="rounded-xl border border-slate-300 px-5 py-3 text-sm font-bold text-slate-700 disabled:opacity-50">Cancel job</button>
        </div>
      </div>}
      {Array.isArray(selected.asset_substitutions) && selected.asset_substitutions.length > 0 && <div className="rounded-xl border border-amber-200 bg-amber-50 p-4">
        <p className="text-sm font-black text-amber-900">Procedural asset substitutions</p>
        <ul className="mt-2 space-y-1 text-xs text-amber-900">{selected.asset_substitutions.map((item, index) => <li key={index}>{item.sceneId}: {item.requestedAsset} → {item.resolvedAsset} ({item.type})</li>)}</ul>
      </div>}
      {selected.status === 'completed' && selected.video_url && <div className="space-y-3">
        <video controls playsInline preload="metadata" src={selected.video_url} className="mx-auto max-h-[720px] w-full max-w-3xl rounded-2xl bg-black" />
        <div className="flex flex-wrap items-center gap-3"><a href={selected.video_url} target="_blank" rel="noreferrer" className="rounded-xl bg-blue-700 px-5 py-3 text-sm font-black text-white">Open / download MP4</a><span className="text-xs text-slate-500">{selected.duration_seconds ? Number(selected.duration_seconds).toFixed(1) + ' seconds' : ''} · {selected.storage_provider || 'stored video'}</span></div>
      </div>}
      {selected.status === 'failed' && <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800"><p className="font-bold">Render failed</p><p className="mt-1 break-words">{selected.error_details || 'No additional error details were saved.'}</p><button disabled={busy} onClick={() => jobAction('retry')} className="mt-3 rounded-lg bg-rose-700 px-4 py-2 font-bold text-white disabled:opacity-50">Retry job</button></div>}
      {['queued', 'processing'].includes(selected.status) && <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-slate-50 p-4 text-sm"><span className="text-slate-600">Worker stage: <strong>{label(selected.stage)}</strong></span><button disabled={busy} onClick={() => jobAction('cancel')} className="rounded-lg border border-slate-300 px-4 py-2 font-bold text-slate-700 disabled:opacity-50">Cancel</button></div>}
      {selected.status === 'cancelled' && <p className="rounded-xl bg-slate-50 p-4 text-sm text-slate-500">This job was cancelled.</p>}
    </section>}
  </main>;
}
