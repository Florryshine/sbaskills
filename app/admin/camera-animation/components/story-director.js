'use client';

import { useEffect, useState } from 'react';
import { planStoryScenes } from '../../../../lib/camera-animation/story-director';

export default function StoryDirector({ narrationDuration = 0, onPlanGenerated }) {
  const [script, setScript] = useState('');
  const [duration, setDuration] = useState('');
  const [planText, setPlanText] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (narrationDuration > 0) setDuration(String(Number(narrationDuration.toFixed(2))));
  }, [narrationDuration]);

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
          <p className="text-xs font-black uppercase tracking-wider text-blue-700">Phase 4 · Story Director</p>
          <h2 className="mt-1 text-xl font-black text-slate-900">Turn narration into an editable storyboard</h2>
          <p className="mt-1 max-w-3xl text-sm leading-6 text-slate-600">
            Paste the story. The local rule-based planner splits it into scenes and suggests settings, character actions, props and camera direction. No AI request or paid API is used.
          </p>
        </div>
        <span className="rounded-full border border-blue-200 bg-white px-3 py-1.5 text-xs font-bold text-blue-800">LOCAL · RULE-BASED</span>
      </div>

      <label className="mt-4 block text-sm font-bold text-slate-700" htmlFor="story-director-script">Story / narration text</label>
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
