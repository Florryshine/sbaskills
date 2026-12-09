'use client';

import { useMemo, useState } from 'react';
import { buildMixedVisualPlan, MIXED_VISUAL_ENGINES } from '@/lib/mixed-visual-studio/orchestrator.mjs';
import { TEMPLATE_CATALOG } from '@/lib/template-studio/catalog.mjs';

const sample = [
  { id: 'opening', title: 'Introduce the idea', narration: 'Start with a clear explanation of the topic and why it matters.', durationSeconds: 8, engine: 'stick-figure' },
  { id: 'demonstration', title: 'Show how it works', narration: 'Demonstrate the main mechanism with a three-dimensional visual explanation.', durationSeconds: 12, engine: 'zach-3d', templateId: 'breakdown' },
  { id: 'recap', title: 'Summarise the lesson', narration: 'Reinforce the key points with a clean visual summary.', durationSeconds: 8, engine: 'story-motion', templateId: 'minimalistic-graphics' },
];

export default function MixedVisualStudio() {
  const [topic, setTopic] = useState('How the human heart works');
  const [raw, setRaw] = useState(JSON.stringify(sample, null, 2));
  const [plan, setPlan] = useState(null);
  const [error, setError] = useState('');

  const templateOptions = useMemo(() => TEMPLATE_CATALOG.map((item) => ({
    id: item.id,
    engine: item.engineTarget,
    label: item.name,
  })), []);

  function createPlan() {
    try {
      const next = buildMixedVisualPlan({ topic, segments: JSON.parse(raw) });
      setPlan(next);
      setError('');
    } catch (cause) {
      setPlan(null);
      setError(cause instanceof Error ? cause.message : 'Could not create the orchestration plan.');
    }
  }

  return (
    <main className="mx-auto max-w-6xl space-y-6 p-4 sm:p-6">
      <header className="space-y-2">
        <p className="text-xs font-black uppercase tracking-[.24em] text-blue-700">STAGE 3 · ENGINE ORCHESTRATION</p>
        <h1 className="text-3xl font-black text-slate-950">Mixed Visual Studio</h1>
        <p className="max-w-3xl text-sm leading-6 text-slate-600">
          One video plan can route different parts of a lesson through the engines best suited to them.
          The orchestration layer preserves segment order, narration, timing and template compatibility.
        </p>
      </header>

      <section className="grid gap-4 md:grid-cols-3">
        {Object.values(MIXED_VISUAL_ENGINES).map((engine) => (
          <article key={engine.id} className="rounded-2xl border border-slate-200 bg-white p-4">
            <p className="font-extrabold text-slate-900">{engine.label}</p>
            <p className="mt-1 text-xs text-amber-700">Production adapter pending</p>
            <p className="mt-2 text-xs text-slate-500">Adapter: {engine.adapterId}</p>
          </article>
        ))}
      </section>

      <section className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(300px,.8fr)]">
        <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5">
          <div>
            <label htmlFor="mixed-topic" className="mb-2 block text-sm font-bold text-slate-800">Video topic</label>
            <input id="mixed-topic" value={topic} onChange={(event) => setTopic(event.target.value)}
              className="w-full rounded-xl border border-slate-300 px-4 py-3 text-sm outline-none focus:border-blue-600"
              placeholder="Enter the lesson or story topic" />
          </div>
          <div>
            <label htmlFor="mixed-segments" className="mb-2 block text-sm font-bold text-slate-800">Orchestration input</label>
            <p className="mb-2 text-xs leading-5 text-slate-500">
              Ordered segment data supplied by the future topic-to-scene planner. Each segment declares its engine;
              optional templates must match that engine. This is an admin integration surface, not a student-facing scene editor.
            </p>
            <textarea id="mixed-segments" value={raw} onChange={(event) => setRaw(event.target.value)}
              spellCheck={false} className="min-h-[390px] w-full rounded-xl border border-slate-300 p-3 font-mono text-xs leading-5 outline-none focus:border-blue-600" />
          </div>
          {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}
          <button type="button" onClick={createPlan}
            className="rounded-xl bg-blue-700 px-5 py-3 text-sm font-extrabold text-white hover:bg-blue-800">
            Build orchestration plan
          </button>
        </div>

        <aside className="space-y-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-5">
            <h2 className="font-extrabold text-slate-900">Available visual templates</h2>
            <div className="mt-3 flex flex-wrap gap-2">
              {templateOptions.map((template) => (
                <span key={template.id} className="rounded-full bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-700">
                  {template.label} · {template.engine}
                </span>
              ))}
            </div>
          </div>

          <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5">
            <h2 className="font-extrabold text-amber-950">Current production boundary</h2>
            <p className="mt-2 text-sm leading-6 text-amber-900">
              This stage creates and validates a deterministic multi-engine hand-off manifest. It does not yet render
              a combined MP4. The individual engines still need their complete topic-to-video production pipelines,
              narration/audio hand-off, and a final composition renderer.
            </p>
            <p className="mt-3 text-xs font-bold text-amber-900">The existing SBA Whiteboard is deliberately excluded and untouched.</p>
          </div>
        </aside>
      </section>

      {plan && (
        <section className="space-y-3 rounded-2xl border border-emerald-200 bg-white p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-extrabold text-slate-900">Validated orchestration manifest</h2>
            <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-bold text-amber-900">PLAN ONLY · NOT RENDERABLE</span>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-xl bg-slate-50 p-3"><p className="text-xs text-slate-500">Segments</p><p className="text-2xl font-black">{plan.segments.length}</p></div>
            <div className="rounded-xl bg-slate-50 p-3"><p className="text-xs text-slate-500">Engines coordinated</p><p className="text-2xl font-black">{plan.engines.length}</p></div>
            <div className="rounded-xl bg-slate-50 p-3"><p className="text-xs text-slate-500">Planned duration</p><p className="text-2xl font-black">{plan.totalDurationSeconds}s</p></div>
          </div>
          <pre className="max-h-[480px] overflow-auto rounded-xl bg-slate-950 p-4 text-xs leading-5 text-slate-100">{JSON.stringify(plan, null, 2)}</pre>
        </section>
      )}
    </main>
  );
}
