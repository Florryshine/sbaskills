'use client';

import { useEffect, useState } from 'react';
import { planStoryScenes } from '../../../../lib/camera-animation/story-director';

export default function StoryDirector({ narrationDuration = 0, onPlanGenerated }) {
  const [script, setScript] = useState('');
  const [storyIdea, setStoryIdea] = useState('');
  const [desiredMoral, setDesiredMoral] = useState('');
  const [audience, setAudience] = useState('Children aged 8–12');
  const [tone, setTone] = useState('Funny, engaging and memorable');
  const [language, setLanguage] = useState('English');
  const [storyLength, setStoryLength] = useState('90');
  const [generatingScript, setGeneratingScript] = useState(false);
  const [generatedDetails, setGeneratedDetails] = useState(null);
  const [duration, setDuration] = useState('');
  const [planText, setPlanText] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (narrationDuration > 0) setDuration(String(Number(narrationDuration.toFixed(2))));
  }, [narrationDuration]);

  const generateScript = async () => {
    if (storyIdea.trim().length < 3) {
      setError('Tell Gemini the topic or idea first.');
      return;
    }
    setGeneratingScript(true);
    setError('');
    try {
      const response = await fetch('/api/admin/camera-animation/script', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          topic: storyIdea,
          moral: desiredMoral,
          audience,
          tone,
          language,
          durationSeconds: Number(storyLength),
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Gemini could not write the story.');
      setScript(result.script);
      setGeneratedDetails(result);
      setPlanText('');
      setError(`Gemini wrote “${result.title}”. Review or edit the narration, then generate the storyboard.`);
    } catch (issue) {
      setError(issue.message || 'Could not generate the story.');
    } finally {
      setGeneratingScript(false);
    }
  };

  const generate = () => {
    const plan = planStoryScenes(script, { durationSeconds: Number(duration) || undefined });
    setPlanText(JSON.stringify(plan, null, 2));
    setError('');
    if (!plan.scenes.length) setError('Enter a story or narration first.');
    else onPlanGenerated?.(plan);
  };

  const applyEditedPlan = () => {
    try {
      const plan = JSON.parse(planText);
      if (!Array.isArray(plan.scenes) || !Array.isArray(plan.characterCues)) {
        throw new Error('The plan must contain scenes and characterCues arrays.');
      }
      onPlanGenerated?.(plan);
      setError('Edited storyboard and character cues applied.');
    } catch (issue) {
      setError(issue.message || 'The storyboard JSON is invalid.');
    }
  };

  return (
    <section className="rounded-2xl border border-blue-200 bg-blue-50/60 p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-black uppercase tracking-wider text-blue-700">Phase 4 · Story Director + Gemini Scriptwriter</p>
          <h2 className="mt-1 text-xl font-black text-slate-900">Turn narration into an editable storyboard</h2>
          <p className="mt-1 max-w-3xl text-sm leading-6 text-slate-600">
            Let Gemini write the story from a short idea, then let the local rule-based planner split it into scenes and suggest settings, actions, props and camera direction. Only script writing uses Gemini; planning and rendering remain local.
          </p>
        </div>
        <span className="rounded-full border border-blue-200 bg-white px-3 py-1.5 text-xs font-bold text-blue-800">GEMINI SCRIPT · LOCAL DIRECTOR</span>
      </div>

      <div className="mt-4 rounded-xl border border-blue-200 bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div><h3 className="font-black text-slate-900">Too lazy to write? Let Gemini write it 😂</h3><p className="text-xs text-slate-500">Give it an idea and optional moral. Gemini returns a complete narration plus visual asset suggestions.</p></div>
          <span className="rounded-full bg-blue-50 px-3 py-1 text-[10px] font-black text-blue-800">OPTIONAL AI SCRIPTWRITER</span>
        </div>
        <label className="mt-3 block text-sm font-bold text-slate-700">Story idea / topic</label>
        <textarea value={storyIdea} onChange={(event) => setStoryIdea(event.target.value)} placeholder="e.g. A proud boy who refuses to listen to advice…" className="mt-1 min-h-20 w-full rounded-lg border border-slate-300 p-3 text-sm" />
        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <label className="text-xs font-bold text-slate-700">Moral lesson (optional)<input value={desiredMoral} onChange={(e) => setDesiredMoral(e.target.value)} placeholder="e.g. Listen before you act" className="mt-1 w-full rounded-lg border border-slate-300 p-2 text-sm font-normal" /></label>
          <label className="text-xs font-bold text-slate-700">Audience<select value={audience} onChange={(e) => setAudience(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 p-2 text-sm font-normal"><option>Children aged 5–7</option><option>Children aged 8–12</option><option>Teenagers</option><option>General family audience</option></select></label>
          <label className="text-xs font-bold text-slate-700">Approximate duration<select value={storyLength} onChange={(e) => setStoryLength(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 p-2 text-sm font-normal"><option value="45">45 seconds</option><option value="90">1.5 minutes</option><option value="120">2 minutes</option><option value="180">3 minutes</option><option value="300">5 minutes</option></select></label>
          <label className="text-xs font-bold text-slate-700">Tone<input value={tone} onChange={(e) => setTone(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 p-2 text-sm font-normal" /></label>
          <label className="text-xs font-bold text-slate-700">Language<input value={language} onChange={(e) => setLanguage(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 p-2 text-sm font-normal" /></label>
        </div>
        <button onClick={generateScript} disabled={generatingScript || storyIdea.trim().length < 3} className="mt-3 rounded-xl bg-slate-900 px-5 py-3 text-sm font-black text-white disabled:opacity-50">{generatingScript ? 'Gemini is writing…' : '✨ Generate my story with Gemini'}</button>
        {generatedDetails ? <p className="mt-2 text-xs text-emerald-700">Generated visual brief: {generatedDetails.characters?.map((character) => character.name).join(', ') || 'No characters listed'} · Settings: {generatedDetails.environments?.join(', ') || 'Not specified'} · Props: {generatedDetails.props?.join(', ') || 'Not specified'}</p> : null}
      </div>

      <label className="mt-4 block text-sm font-bold text-slate-700" htmlFor="story-director-script">Story / narration text (editable)</label>
      <textarea
        id="story-director-script"
        value={script}
        onChange={(event) => setScript(event.target.value)}
        placeholder="Paste the complete narration here. Each sentence becomes an editable scene starting point."
        className="mt-2 min-h-36 w-full rounded-xl border border-slate-300 bg-white p-3 text-sm leading-6 text-slate-900"
      />

      <div className="mt-3 flex flex-wrap items-end gap-3">
        <label className="block text-sm font-semibold text-slate-700">
          Narration duration (seconds)
          <input
            type="number"
            min="1"
            step="0.1"
            value={duration}
            onChange={(event) => setDuration(event.target.value)}
            placeholder="Auto-estimate"
            className="mt-1 block w-44 rounded-lg border border-slate-300 bg-white px-3 py-2"
          />
        </label>
        <button onClick={generate} className="rounded-xl bg-blue-700 px-5 py-3 text-sm font-black text-white hover:bg-blue-800">
          Generate storyboard
        </button>
        <span className="text-xs text-slate-500">
          {narrationDuration > 0 ? 'Duration filled from the loaded narration audio.' : 'Without audio, timing is estimated from the narration word count.'}
        </span>
      </div>

      {planText && (
        <div className="mt-5 rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-black text-slate-900">Editable scene plan</h3>
              <p className="text-xs text-slate-500">Review and edit the JSON. Uncertain assets are flagged instead of being guessed.</p>
            </div>
            <button onClick={applyEditedPlan} className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-black text-white hover:bg-emerald-700">
              Apply edited plan & cues
            </button>
          </div>
          <textarea
            value={planText}
            onChange={(event) => setPlanText(event.target.value)}
            spellCheck={false}
            aria-label="Editable generated storyboard JSON"
            className="mt-3 min-h-80 w-full rounded-xl border border-slate-300 bg-slate-950 p-3 font-mono text-xs leading-5 text-emerald-100"
          />
        </div>
      )}
      {error && <p role="status" className="mt-3 text-sm font-semibold text-blue-900">{error}</p>}
      <p className="mt-3 text-xs leading-5 text-slate-500">
        Important: this is structured pre-production, not full natural-language understanding. Keyword rules can misread context. Scene selection, 3D model matching, staging and camera suggestions must be reviewed before rendering.
      </p>
    </section>
  );
}
