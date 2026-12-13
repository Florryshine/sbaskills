# Stick Figure 2D Production Engine

## What it is

The production renderer uses the same illustrated Canvas stick-figure rig as the liked admin preview. It is independent from the Remotion Stickman engine (Ben/Maya/Prof) and from Zach 3D. The hand-authored preview remains intact as the fallback sample.

## Pipeline

1. Admin creates a topic, question, story, script or explanation job.
2. A dedicated worker generates a narration script and a data-only scene plan.
3. The job pauses in `awaiting_review`. The admin reviews the narration and generated Canvas preview.
4. Approval queues the saved script/scene plan for rendering.
5. The worker synthesizes each scene using the existing SBA Nigerian-English TTS service.
6. Measured clip durations replace estimated scene timings; word caption times are derived from the measured scene clips.
7. The worker generates a deterministic procedural music bed and scene-triggered cartoon SFX using SBA's existing audio synthesis modules.
8. The original Canvas renderer runs in Playwright; FFmpeg muxes and normalizes narration/music/SFX.
9. FFprobe verifies H.264/AAC, dimensions, 30 FPS, duration and audio/video presence.
10. The worker uploads the MP4 through the shared SBA video-storage adapter and registers a Knowledge Asset, Content Asset and primary Media File.

## v1 limits

- Vertical 9:16 only.
- 30 FPS.
- 20–120 seconds.
- 720p or 1080p output.
- One to six reusable stick-figure characters per story.
- No automatic social publishing.
- The preview is data-driven; generated scene plans contain no executable JavaScript.
- Word timings are estimated proportionally inside measured scene narration clips. They are not forced-alignment phoneme timestamps.

## Database

Migration: `supabase/migrations/20261213090000_stick_figure_production_jobs.sql`.

It adds `stick-figure` to the existing `upstream_template_jobs` queue, excludes it from the generic worker's claim RPC, and adds `claim_stick_figure_job()` for the dedicated worker. It does not create a competing jobs table.

Apply the migration before enabling the API/worker in production.

## Worker

Workflow: `.github/workflows/stick-figure-worker.yml`.

Required GitHub Actions secrets:
- `NEXT_PUBLIC_SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`
- At least one configured SBA LLM provider key (Gemini, Groq, OpenRouter or Hugging Face, matching the existing fallback chain).
- `TTS_ENDPOINT` if the existing free Edge TTS endpoint is not configured by the deployment.
- Existing storage secrets when the selected `VIDEO_STORAGE_PROVIDER` is R2.

The workflow installs FFmpeg and the original Playwright/Chromium runtime with `bash vendor/claude-animation-skills/kit/setup.sh`. It does not install the optional 1 GB local Kokoro/Parakeet voice models and does not require a manually started Termux worker.

## Tests

```bash
npm run test:stick-figure-production
node --check local-video-renderer/stick-figure-worker.js
node --check public/story-animation/stick-figure/generated-shots.js
```

A successful unit/integration test run is not the same as a real production render. The first approved job must still complete the full worker, MP4 verification, upload and library-registration path.
