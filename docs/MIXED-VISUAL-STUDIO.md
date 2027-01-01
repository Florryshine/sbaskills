# SBA Mixed Visual Studio

## Scope

`/admin/mixed-visual-studio` is a real multi-engine production system. One
topic becomes a complete video that combines different SBA engines:

```
Stick Figure 2D (opening)  →  Zach-style 3D (demonstration)
→  Story Motion 2D (explanation)  →  Motion Graphics (takeaways)
```

Every segment is rendered by that engine's actual production renderer, then
the segments are concatenated, a shared music bed is mixed over the shared
narration timeline, and the final MP4 is validated and registered. The
Whiteboard engine is deliberately excluded and untouched.

## Production adapters (`lib/mixed-visual-studio/adapters.mjs`)

| Engine | Renderer | Notes |
| --- | --- | --- |
| `motion-graphics` | Remotion `MotionGraphicsVideo` | scene plan from the segment narration, narration baked in |
| `story-motion` | Remotion `SBAStoryAnimation` | project JSON with per-scene audio; captions from narration |
| `stick-figure` | original upstream Canvas engine (Playwright) | deterministic scene plan validated by the stick-figure contract, re-timed to measured narration |
| `zach-3d` | original upstream Three.js engine (Playwright) | fixture-template plan, audio-aligned, rendered by the original renderer |

All segments are 1080x1920 @ 30 FPS H.264 + AAC narration.

## Pipeline (worker: `local-video-renderer/mixed-visual-worker.js`)

1. **Plan** — `autoPlanMixedVisualVideo` writes the script (LLM, deterministic
   fallback) and splits it into a multi-engine segment sequence. No manual
   scene entry required. Plans can also be reviewed and re-planned.
2. **Narration timeline** — one narration track per segment (TTS, measured),
   checkpointed on the project row.
3. **Engine renders** — each segment renders through its adapter with the
   per-segment progress visible in the studio.
4. **Compose** — segments are concatenated into one storyboard.
5. **Mix** — the concatenated narration plus a shared procedural music bed.
6. **Validate** — the shared output gate (codecs, dimensions, duration,
   black frames). No unvalidated video is ever marked complete.
7. **Register** — R2 upload + `content_assets` / `media_files`.

## Queue

`mixed_visual_projects` + `mixed_visual_jobs` (claim RPC with stale-lease
takeover, heartbeats, attempt budget), `mixed_visual_workers` liveness, and
GitHub Actions dispatch (`mixed-visual-render` repository_dispatch + a
5-minute scheduled worker with a cheap queue pre-check + the kit install for
the Playwright engines). See `.github/workflows/mixed-visual-worker.yml`.

## Tests

`npm run test:mixed-visual-studio` — plan validation, adapter registry,
worker wiring and a REAL two-engine render (motion-graphics + story-motion)
that is assembled, mixed and validated end-to-end.
