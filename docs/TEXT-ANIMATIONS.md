# SBA Text Animations Engine

## Scope

`/admin/text-animations` is a full topic-to-video engine: a **topic**, a
**motivational message** or a **supplied script** becomes a narrated,
captioned, kinetic-typography MP4 — planned, narrated, rendered, validated and
registered by the same durable worker pattern as the other SBA engines.

The in-browser preview the page used to have remains (it previews the exact
production composition), but production no longer depends on the browser:
the worker renders with the shared Remotion bundle.

## Pipeline

1. **Plan** (`lib/text-animations/planner.mjs`): objective, audience, script
   (LLM via the shared fallback chain, deterministic fallback so planning
   works with no provider configured) and a scene-by-scene storyboard:
   on-screen text (max 8 words per scene), an emphasis word, an animation
   mode and an estimated duration per scene.
2. **Narration**: per-scene TTS via `synthesizeLine` (Gemini → Edge chain,
   Nigerian English voices), measured with ffprobe, checkpointed per scene.
3. **Audio**: procedural music bed (template-style aware: cinematic presets
   get cinematic music) and subtle emphasis SFX, both from the shared
   `lib/motion/audio` synths.
4. **Render**: the `TextAnimationsVideo` Remotion composition — 5 visual
   presets (Impact / Editorial / Neon Rush / Minimal / Cinematic), 8
   word-animation modes (pop, wave, slam, bounce, spin, float, drop, rise),
   dynamic animated backgrounds, animated shapes, word-by-word highlight
   captions synced to narration timings, brand chrome. 9:16 / 1:1 / 16:9 at
   1080p 30 FPS.
5. **Validate** (`lib/video-validation.mjs`): codecs, dimensions, frame rate,
   duration tolerance, minimum size and black-frame detection. A job only
   completes when the MP4 passes.
6. **Register**: R2 upload (`uploadFinalVideo`) + `content_assets` /
   `media_files` rows.

## Queue

`text_animation_projects` + `text_animation_jobs` (claim RPC with stale-lease
takeover, heartbeats, attempt budget), `text_animation_workers` liveness, and
GitHub Actions dispatch (`text-animation-render` repository_dispatch + a
5-minute scheduled worker with a cheap queue pre-check + a per-minute DB
sweeper). See `.github/workflows/text-animation-worker.yml`.

## Tests

`npm run test:text-animations` — planner determinism/fallback/limits, queue
and worker wiring, and a REAL render through the production composition that
must pass output validation.
