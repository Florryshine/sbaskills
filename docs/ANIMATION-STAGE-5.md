# Stage 5 — Connect Stick Figure 2D production

This stage connects the new independent `/admin/stick-figure` workspace to the existing, durable Stickman production system.

## What changed

- Adds a topic-first production panel to the Stick Figure workspace.
- Uses the existing authenticated `/api/admin/stickman-engine` job API.
- Reuses `stickman_jobs`, `claim_stickman_job()`, and `local-video-renderer/stickman-worker.js`.
- Polls the real job status and displays the finished MP4 when the worker marks the job ready.
- Exposes retry for failed jobs using the existing retry endpoint.
- Disables social auto-publishing for this new workspace; generating a teaching video must not silently publish it to connected channels.
- Does not introduce another queue, worker, TTS provider, renderer or storage implementation.

## Existing production path reused

The worker already performs AI SceneScript generation and validation, free TTS narration, deterministic timeline compilation, Remotion rendering, final-video upload through `lib/storage/videoStorage.js`, and idempotent content/media metadata persistence. The new panel is the missing UI connection into that established path.

## Boundaries

- This slice connects Stick Figure 2D only. Story Motion and Zach-style 3D remain separate follow-up integrations.
- It does not modify the existing Whiteboard engine.
- It does not claim a successful live render without a configured worker and Supabase environment.
- R2 is used when `VIDEO_STORAGE_PROVIDER=r2`; otherwise the existing configured storage provider remains authoritative.

## Validation

Run `npm run test:animation-stage-5`. A live production acceptance run still requires the deployed admin session, applied Stickman migrations, configured worker dispatch and valid TTS/render environment.
