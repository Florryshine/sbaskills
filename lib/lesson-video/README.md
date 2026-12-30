# Lesson Video Engine (LVE)

**Topic in → finished educational video out.** Enter "How does the human heart pump blood?"; the engine researches the topic, writes an engaging educational story, plans every scene, narrates it with TTS, animates the visuals, mixes music under the narration, renders the MP4, and registers it in the content library — one submit, no per-scene manual work.

Built on 2026-12-30 after a full investigation of the repo's 14 existing engines. LVE **orchestrates rather than duplicates**: it reuses the shared LLM chain, TTS, storage, job-queue pattern and Remotion install, and delegates scenes to the existing engines where they are the best teacher (whiteboard-engine for equations/derivations). The full investigation and the four reference-video analyses are in `docs/lesson-video/` (architecture-report.md and video-analyses.md) — see the architecture report for what each existing engine does.

## Files

| File | Role |
|---|---|
| `lib/lesson-video/schema.js` | Project schema: 12-scene grammar, normalization, validation contracts (pacing rules, stat-needs-source honesty rule) |
| `lib/lesson-video/topic-intelligence.js` | Module A: topic → researched TopicModel (knowledge-asset path + LLM path with reflect loop) |
| `lib/lesson-video/scene-planner.js` | Modules B+C: storytelling + scene planning (LLM → validated plan; architect fallback refuses to fabricate) |
| `lib/lesson-video/visual-selector.js` | Module D: executor per scene; deterministic whiteboard-DSL emission; `LVE_EXECUTORS` allow-list |
| `lib/lesson-video/pipeline.js` | Orchestrates A→D into the plan the worker executes |
| `remotion/lesson-video/LessonVideoVideo.jsx` | The native flat-vector explainer renderer (FuseSchool-style grammar, 12 scene renderers) |
| `local-video-renderer/lesson-video-worker.js` | Durable worker: claim → research → plan → TTS (measured durations) → timeline → render → mix → upload → register |
| `app/api/admin/lesson-video/route.js` | POST (fast insert only), GET list/`?id=`, PATCH retry |
| `app/admin/lesson-video/page.js` | Admin studio: one-field form, stage stepper, video preview + download |
| `supabase/migrations/20261230120000_lesson_video_engine.sql` | Job table + claim RPC (SKIP LOCKED + stale-lease takeover + poison pill) + workers table |
| `tests/lesson-video-contract.test.mjs` | Contract tests: `npm run test:lesson-video` |

## Run

1. Apply the migration (Supabase).
2. `bun local-video-renderer/lesson-video-worker.js` (or `LESSON_VIDEO_RUN_ONCE=1` for a drain pass).
3. `/admin/lesson-video` → enter a topic → submit. Poll until `ready`.
4. Env: only the standard Supabase keys are required; Gemini/Groq keys improve planning; `LVE_EXECUTORS` (default `native,whiteboard`).

## Compatibility guarantees

Zero edits to any existing engine's tables/workers/routes. `remotion/Root.jsx` gains exactly one import + one `<Composition id="SBALessonVideo">` (additive; `tests/remotion-root.test.mjs` still guards the entry). `content_assets`/`media_files` writes are keyed by `metadata.lesson_video_job_id` — no collision with other engines. The whiteboard hand-off emits DSL validated by whiteboard-engine's own parser contract. stick-figure and zach-3d are deliberately NOT executors: their pipelines carry admin approval gates that must never be bypassed.
