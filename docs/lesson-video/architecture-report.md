# sbaskills — Architecture & Compatibility Report

**Repo:** github.com/florryshine/sbaskills ("Shiney Brain Academy", Next.js 14.2.30 + Supabase + Remotion 4.0.541)
**Purpose:** decide exactly what the new AI Educational Video Production Engine reuses vs builds, without breaking any existing engine.
**Method:** full clone inspected; every claim below verified in actual source (paths given). Four parallel deep investigations + first-hand re-verification of every load-bearing integration point.

---

# PART 1 — WHAT EXISTS (engine-by-engine)

All ~14 render-capable engines follow one **durable-job contract**:

```
admin page (form + stage-checklist polling)
  → POST route (creates job row, does only fast validation; LLM never runs in serverless fn)
  → <engine>_jobs table (status/stage/stage_message/claim_token/heartbeat_at/attempt_count)
  → claim_<engine>_job() RPC (FOR UPDATE SKIP LOCKED + stale-lease takeover + 3-strike poison pill)
  → Bun worker in local-video-renderer/ (claim → heartbeat lease → stages → resume-from-artifact)
  → render (Remotion bundle + renderMedia h264, or Chrome frame-dump + ffmpeg mux)
  → uploadFinalVideo → lesson-videos bucket (R2 default via lib/storage/videoStorage.js)
  → idempotent content_assets (asset_type 'creator_video', status 'draft') + media_files upsert
  → review in /admin/social-engine → publish_jobs → lib/publish-engine.js (token refresh per channel)
```

## 1.1 Engine capability matrix

| Engine | Real MP4 | Animation | Narration/Audio | Timeline/Scenes | Auto topic→video | State |
|---|---|---|---|---|---|---|
| **whiteboard-engine (v3)** | ✅ 1080p h264, Remotion | ✅✅ progressive stroke-draw, word-synced text reveal, photo pen, camera push | ✅ Gemini→edge-proxy per scene | ✅ DSL→VideoSpec→Timeline JSON | ✅ topic + subject + duration → finished draft (LLM in worker) | **Production. Canonical pattern.** |
| **visual-learning-engine** | ✅ 3 aspects, storage-budget re-encode | ✅ Ken Burns, crossfades, spring pops, count-up stats, shot carousel | ✅ 5-provider chain + loudnorm + **procedural music with ducking** | ✅ 10 scene types, deterministic | ✅ topic → finished draft + auto-publish | Production |
| **stickman-engine** | ✅ (worker) | ✅✅ rigged stickman, run/push/walk, props, camera follow/focus | ✅ narration + SFX + procedural music mix | ✅ cinematic scene JSON (cast/props/actions/camera/dialogue) | ✅ story pipeline | Production |
| **stick-figure (story-motion)** | ✅ (worker, awaiting_review gate) | ✅ canvas rig, actions idle/look/bounce/grow/wave/walk/point | ✅ ffmpeg concat + music + SFX (sidechain duck) | ✅ story project schema v1 | ✅ via auto-story script | Production w/ approval gate |
| **zach-3d** | ✅ (worker) | ✅ three.js procedural human/IK | ✅ audio-mix pipeline | ✅ scene-contract | ✅ via auto-story | Production |
| **cartoon-studio** | ✅ (worker) | ✅✅ CharacterDNA cast, expressions/actions, visual concepts, layouts | ✅ | ✅ storyboard JSON | ✅ KA-driven compose | Production |
| **character-engine (2D/3D)** | ✅ (worker) | ✅ | ✅ one aligned narration track, scene-lengthening | ✅ | partial | Production |
| **motion-graphics** | ✅ (worker) | ✅ direction-engine creative direction | ✅ narration + procedural music + SFX | ✅ | ✅ via auto-story (ENGINE=motion) | Production |
| **template-studio** | ⚠️ preview only; upstream render jobs exist | template adapters | ⚠️ | mixed plan only | ❌ | Integration-pending |
| **mixed-visual-studio** | ❌ planner only (`renderable:false` by design) | — | — | hand-off manifest only | ❌ | **Gap the new engine fills** |
| **video-studio** | ✅ **in-browser** (@remotion/web-renderer WebCodecs) | ✅ 5 format composition | ✅ KA narration cache | ✅ | partial (manual image picks) | Client-render |
| **auto-video (auto-story)** | ✅ GitHub Actions | per engine | ✅ EdgeTTS per scene | ✅ | ✅ fully auto | **Orphan results: no DB row, no content_assets** |
| **image-explainer** | ✅ (worker) | ✅ annotate-over-image | ✅ word-timed manifest | ✅ | partial (human gates by design) | Production |
| **tegaki-studio** | ✅ (worker) | ✅ handwritten notebook + 40 timed illustrations | ✅ | ✅ | partial (manual assembly) | Production |
| **podcast engine** | audio-only | — | ✅✅ dual-host TTS + effects | ✅ segments | ✅ | Production |
| **whiteboard_animation_2** | ✅ but Python/Pillow standalone | primitive mask wipes | supplied only | minimal | ❌ | Isolated R&D prototype; zero app integration |

## 1.2 Shared infrastructure (verified)

- **LLM:** `lib/llmFallbackChain.js` — `generateWithFallback(prompt, parseFn, validateFn, maxTokens)`; chain Gemini (3 keys × 3 models) → Groq (3 keys) → OpenRouter → HuggingFace; validation-driven stopping + one-shot repair prompt; timeouts via AbortController. Models centralized in `lib/aiModels.js`.
- **TTS:** `lib/podcastTTS.js` — `synthesizeLine(text, speaker, emotion)`; Gemini TTS primary (Kore/Charon, emotion→style directives), Edge-proxy fallback (`TTS_ENDPOINT`), WAV normalize, 150-wpm estimator.
- **Storage:** `lib/storage/videoStorage.js` — `uploadFinalVideo/uploadStoredAsset/downloadStoredAsset`; provider `r2` (hand-rolled SigV4) default, Cloudinary/Supabase alternates; HEAD-verified.
- **Audio mix (ffmpeg patterns in repo):** music+voice sidechain-ducked mix, narration concat, SFX adelay overlay, loudnorm −16 LUFS, atempo fit; procedural music bed + SFX kit in `lib/motion/audio/{music,sfx}.js`.
- **Images:** `lib/image-search.js` + `lib/image-engine.js` (Pexels/Pixabay/Wikimedia ranked multi-search), Pollinations free AI (visual-learning), Gemini image gen (notebook-studio `generateIllustration`).
- **Knowledge:** `knowledge_assets` table (research source of truth: key_concepts, facts, misconceptions…) + `lib/literature/chapter-content.js` grounding; narration dedup cache via `ka_components` + `lib/ka-package/video-adapters.js getOrCreateNarration`.
- **Jobs:** one claim-RPC/heartbeat pattern per engine (list in §1.1); GitHub Actions dispatch via DB triggers + Vault token; Render.com `render.yaml` always-on option.
- **Style prompts:** `lib/podcastStyles.js` pattern — standalone per-style buildPrompt() → single JSON output schema → TTS pipeline unchanged. Already cloned for study notes.
- **Scene normalization:** `lib/story-animation/schema.mjs` `normalizeStoryProject` (clamps, theme hex validation, action/mood/visual enums).

## 1.3 Known broken / incomplete (verified)

1. `@google-cloud/text-to-speech` and `litellm` — declared deps, zero imports.
2. `.env.example` omits `GEMINI_API_KEY*` and all R2 vars (fresh deploys break; R2 is the default provider).
3. Auto-video (auto-story.mjs) renders fine but produces **untracked artifacts** — no job row, no content_assets, no polling UI.
4. Mixed-visual-studio is a planner stub (`renderable: false`); template-studio adapters `integration-pending`, `productionReady: false`.
5. Edge-TTS blocked from datacenter IPs — production narration rides Gemini TTS + free Render.com proxy (single point of failure, third-party).
6. No shared job-polling hook/component — each of ~15 studios re-implements setInterval.
7. Legacy duplicates: `local-video-renderer/worker.js` vs older `worker.mjs`; retired `/api/admin/whiteboard` returns 410 by design.

## 1.4 Additional verified engine facts (character/animation family)

- **stickman-engine** is the deepest character asset: `compile(script: SceneScript, narration: NarrationMap): Timeline` (pure TS, dense per-frame skeletons; Remotion layer only draws); action vocabulary of 30+ verbs (walk, run, push, pull, jump, throw, carry, dance, stumble, sit, cheer…); educational overlays (force arrows, formula cards, title cards); word-timed karaoke captions; camera establish/focus/follow/twoShot/shake + autoDirector; CLI `bun src/render/cli.ts --job job.json`; sample MP4 exists in-repo. NarrationMap keyed `"sceneIndex:lineIndex"` → `{file, dur}`.
- **cartoon-studio** storyboard schema is rich (17 visual concepts, 10 art styles, CharacterDNA with 8 Nigerian presets, timed `beats` choreography, sfx cues, customAssets from the shared `visual_assets` library).
- **motion-graphics** ships directly reusable motion libraries: `remotion/motion/transitions.js` (8 transition types with overlap windows), `camera.js` (pushIn/drift/pan/zoomPunch/shakeLight, deterministic), `easing.js` (15 easings + stagger), `theme.js` (10 fonts registered from `public/fonts`), kinetic text + DataViz elements.
- **character-animation** `lib/character-engine/schema.js` is the cleanest shared character spec (evaluateScene(project, scene, t) — deterministic; parseScript from plain text; 2D/2.5D + Three.js GLB paths).
- **Guard rails to respect:** `tests/remotion-root.test.mjs` esbuild-bundles `remotion/index.js` and requires each composition id registered exactly once — additive Root.jsx registrations must resolve cleanly. `tests/story-animation-routes.test.mjs` and `tests/mixed-visual-studio.test.mjs` lock existing routes/redirects in place. stick-figure and zach-3d carry **admin approval gates**; template-studio catalog flags all 8 upstream templates `productionReady:false` (production renders run through the original python `build.py` renderers).
- `lib/story-animation/production/readiness.mjs` provides the production-readiness gate pattern (mp4-export + r2-upload evidence).

---

# PART 2 — THE NEW ENGINE: "LESSON VIDEO ENGINE" (LVE)

## 2.1 Positioning — build ONE new orchestrating engine, not another parallel silo

The repo's problem is not missing engines — it has 14. What's missing is **the brain**: a topic-intelligence + scene-planning + visual-selection layer that *chooses among* the existing engines per scene and assembles one video. The new engine therefore:

- **Reuses** every render-capable engine as a "visual executor" where possible (whiteboard for derivations, stickman/cartoon for narrative beats, motion-graphics for diagram/stat scenes, template adapters as they land).
- **Owns** the pipeline brain: Topic Intelligence → Educational Storytelling → Scene Planning → Visual Selection → assembly → final render → storage/publish. For scenes where no existing executor fits, LVE renders natively via a new flat-vector explainer composition (FuseSchool-style) — this is the one genuinely new renderer.
- **Never modifies** existing engines' tables, workers, or routes; it sits alongside them and reads their *pure libraries* (never their Remotion trees from Next.js).

## 2.2 The five required modules → concrete design

**A. Topic Intelligence Engine** — `lib/lesson-video/topic-intelligence.js`
- Input: topic string + optional subject/audience/duration.
- Step 1: classify subject (the 10 required domains) via `generateWithFallback` JSON.
- Step 2: **research**: if `knowledgeAssetId` provided → load `knowledge_assets` (already holds key_concepts/facts/examples/misconceptions). Else → research prompt (the deep-research pattern from `app/api/content-engine/generate`) creating a knowledge asset. Facts must carry sources; stats require source names (visual-learning's `stat.source` contract).
- Output `TopicModel`: {subject, bigIdea, misconception[], concept[] (each: name, whatToSee, analogyCandidate), fact[] {text, source}, example[], question[], visualApproachHint[], order}.
- Validation + reflect loop (the whiteboard planner's 3-attempt pattern).

**B. Educational Storytelling Engine** — `lib/lesson-video/storyteller.js`
- Converts TopicModel → narration script following the reference-video educational arc: hook question → roadmap → concept-by-concept (each: statement → visual demonstration → real-world beat) → worked example → recap → outro.
- Narration rules: conversational single-voice, ~150 wpm, short sentences, signposting ("now here's the interesting part…"), misconception confrontation, recap echoes hook.
- Emotion tags per line (feeds TTS style map).
- Style registry following `lib/podcastStyles.js` pattern (styles: `explainer` default, `story_first`, `exam_prep`) — each a standalone prompt, one output schema.

**C. Intelligent Scene Planner** — `lib/lesson-video/scene-planner.js`
- Splits narration into scenes (6–15 s each; scene boundary rules from the video-analysis spec: no consecutive same-type, motion beat ≤6 words).
- Each scene gets full production instructions (all fields the user required): number, narration, estimatedDuration, visualDescription, **visualExecutor** (chosen in D), background palette, characters/objects, camera, textOverlays, sfx, transition, timing.
- Scene types = the 12-type grammar from `docs/lesson-video/video-analyses.md` (title, hook, statement, diagram, process, compare, equation, character-scene, stat, map/timeline, recap, outro).
- Duration planning is provisional (word estimate); the real duration comes from measured TTS audio (whiteboard's `wavDurationSeconds` pattern).

**D. Intelligent Visual Selection Engine** — `lib/lesson-video/visual-selector.js` (the heart)
- For each scene, choose the executor that best serves the *concept*, cost-aware:
  | Concept need | Executor | Notes |
  |---|---|---|
  | Derivation, worked math, term-by-term equations | whiteboard-engine DSL (existing `draw:`/`equation:`/`sync:`) | hand-authored illustrations already include math/physics |
  | Narrative beat, human demonstration, story | stick-figure schema (existing `normalizeStoryProject`) or stickman scene JSON | richest character animation |
  | Cartoon cast, expressive characters | cartoon-studio storyboard format | CharacterDNA |
  | Diagram/flow/process/stat/motion | LVE native flat-vector scenes (new composition) | FuseSchool-style: colour-coded diagram, progressive build |
  | Real-world context | visual-learning imagery chain (stock/AI, `resolveSceneImages`) | existing |
  | History/geography map | zach-3d/template map-route adapter as available | integration-pending → native fallback |
- Decision inputs: scene type, subject, concept's `visualApproachHint`, motion requirement, orientation, existing-engine availability flags (`LVE_EXECUTORS` env allow-list), cost policy (never AI-video when diagram suffices).
- **Assembly:** mixed-visual execution is done by *timeline composition*, not by re-rendering engines: each executor renders its scene segment MP4 (each engine already renders standalone with its own narration+timing inputs), then LVE concatenates with consistent audio and shared end-card. This respects the mixed-visual-studio's documented stance ("independent engines are not production-ready for shared composition") by composing at the MP4/timeline level — which IS production-ready — while the native LVE renderer covers everything the engines can't.

**E. Character & Object Animation** — provided by the existing executors (stickman rig actions: run/push/walk/point; cartoon actions/expressions; whiteboard illustration motion) + LVE native scene component library (magnet, circuit, falling-object, flow-particles, moving-vehicle primitives with parametric animation) rendered in the new flat-vector composition.

**F. Audio & Sync** — `lib/lesson-video/audio.js`
- Per-scene TTS via `synthesizeLine` (emotion per scene), ffprobe-measured durations (never estimates for final timing), word-timing reconstruction (`proportionalWords` from whiteboard `src/narration/align.ts`).
- Procedural music bed + ducking envelope (reuse `lib/motion/audio/music.js` `renderMusicBed` + SFX kit; visual-learning `musicVolumeAtFrame` pattern).
- Final mix: narration + ducked music + SFX via the stick-figure-worker ffmpeg pattern (sidechaincompress + amix + alimiter −16 LUFS).

**G. Render & Delivery** — `local-video-renderer/lesson-video-worker.js`
- Claims `lesson_video_jobs` (new table, cloned from whiteboard jobs migration).
- Stages: `research → script → scenes → visualplan → narration → segments → assembly → render → upload → done` (worker-written only, admin UI just reads — whiteboard contract).
- Per-executor segment renders via each engine's existing CLI entry (whiteboard `src/render/cli.ts --timeline`; visual-learning `cli.ts --job`; story/stick/zach via the `auto-story.mjs` internal path refactored into a callable module) — each segment is h264; assembly with ffmpeg concat + audio re-mix + shared end-card; final upload via `uploadFinalVideo` → `lesson-videos`; idempotent `content_assets`/`media_files` (keyed `metadata.lesson_video_job_id`); optional auto-publish (visual-learning pattern).
- Storage-budget re-encode using `local-video-renderer/visual-learning-encoding.mjs` (44 MiB ceiling).

## 2.3 New native renderer (the one new composition) — `remotion/lesson-video/`
Flat-vector explainer family: `LessonVideoVideo` composition registered in `remotion/Root.jsx` (additive — one import + one `<Composition>` block; nothing existing changes; must keep `tests/remotion-root.test.mjs` green). Scene components implement the 12-type grammar with FuseSchool-grade discipline: pill labels, colour-coded quantities, progressive diagram build, spring pops, count-up stats, VS slides, letterbox bars, icon-badge roadmaps, static camera with element motion. **Reuses `remotion/motion/` directly** — `transitions.js` (8 types), `camera.js`, `easing.js`, `theme.js` fonts, kinetic-text/DataViz element patterns — rather than re-implementing motion primitives. Deterministic timeline JSON → `@remotion/player` preview parity (whiteboard/visual-learning principle).

Executor bridges honor each engine's real contract:
- **whiteboard:** emit DSL (validated by `parseScript`) → segment renders via `whiteboard-engine/src/render/cli.ts --timeline`.
- **stickman:** emit SceneScript + NarrationMap → `compile()` → `src/render/cli.ts --job`.
- **stick-figure / zach-3d:** their workers require approval gates; the visual-selector routes to them only when `LVE_EXECUTORS` explicitly enables them (default off), else falls back to native/cartoon/stickman. No gate bypass.
- **cartoon:** storyboard JSON → cartoon-worker job (its own pipeline handles TTS/render).
- **visual-learning imagery:** call `resolveSceneImages`-style chain directly for real-world context scenes in the native renderer.

## 2.4 API + Admin surface (clones of the canonical pattern)
- `app/api/admin/lesson-video/route.js` — POST {topic, subject?, durationSeconds?, audience?, style?, aspect?, knowledgeAssetId?, autoPublish?} → creates job row only (LLM in worker; 60 s serverless ceiling respected). GET list + `?id=` (job + worker liveness + dispatch), PATCH retry.
- `app/admin/lesson-video/page.js` — form, job list, stage stepper, worker-online badge, Remotion Player preview (bridge component pattern), download link.
- Migration `supabase/migrations/<ts>_lesson_video_jobs.sql` + claim RPC + workers table + auto-dispatch triggers (clone).
- Env: `LESSON_VIDEO_WORKER_POLL_MS`, `LESSON_VIDEO_RUN_ONCE`, `LVE_EXECUTORS` (default all), reuses all existing keys — no new credentials required.
- Sidebar entry in `components/AdminSidebar.js` (one line, additive).

## 2.5 Compatibility rules (non-breaking guarantees)
1. **Zero edits** to any existing engine's tables/workers/routes/compositions; new engine only *imports their pure modules* by relative path (the established pattern: `lib/whiteboard/timeline.js` already imports whiteboard-engine TS safely).
2. Remotion additions are additive imports in `remotion/Root.jsx`; existing compositions untouched.
3. `content_assets`/`media_files` writes are keyed by unique `metadata.lesson_video_job_id` — no collision with other engines' recovery keys.
4. New job table + RPC names are namespaced (`lesson_video_*`) — no shared-queue confusion.
5. All shared-lib calls are the *existing exported functions*; no wrapping or monkey-patching.
6. Tests: `tests/lesson-video-*.test.mjs` following repo contract-test style (schema normalization, scene planner validation, visual-selector policy, worker config) + npm script `test:lesson-video` (additive to package.json scripts).
7. If an executor is offline/unavailable (worker allow-list, env), visual-selector degrades that scene to the native renderer — the pipeline never hard-fails on executor absence.

## 2.6 What we deliberately do NOT build
- No new TTS, storage, LLM, image, or publish infrastructure (all reused).
- No new 3D system (zach-3d exists).
- No AI-generated video clips per scene (cost policy: diagram/animation first — per the user's own instruction).
- No edits inside `sba-style-engine-package/` (frozen reference copy).
- No changes to `whiteboard_animation_2` (isolated R&D).

## 2.7 Sequence (per job)
```
topic → [research: KA load or deep-research prompt → TopicModel]
      → [storyteller → narration script + arc]
      → [scene planner → ScenePlan[] with provisional timing]
      → [visual selector → executor per scene]
      → [TTS per scene (emotion) → measured durations → word timings]
      → [re-plan exact timings; segments dispatched to executors OR native render]
      → [assembly: ffmpeg concat + final audio mix + end-card]
      → [storage-budget encode → lesson-videos → content_assets draft → optional publish_jobs]
```

## 2.8 Effort outline (implementation order)
1. DB migration + claim RPC + route + admin page + worker skeleton (clone whiteboard) — the running shell.
2. Topic intelligence + storyteller + scene planner (LLM modules with validation/reflect loops).
3. Native flat-vector renderer (Remotion) for the 12 scene types — the guaranteed fallback executor.
4. TTS + timeline + assembly + upload (reuse-first).
5. Visual-selector + executor bridges (whiteboard + story/stick first, cartoon/visual-learning next).
6. Tests + README/AGENTS-style doc.
