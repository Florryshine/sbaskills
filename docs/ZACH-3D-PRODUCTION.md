# Zach 3D Films production pipeline

Zach 3D is an independent SBA engine. It uses the vendored original Three.js procedural human rig, props, materials, shot renderer, Playwright browser capture and FFmpeg encoder. The existing armour demonstration remains the default example and regression scene.

## End-to-end flow

1. An admin submits a topic and output settings to `POST /api/admin/zach-3d/jobs`.
2. The API validates the request and inserts a durable `zach_3d_jobs` row. It does not render inside the Next.js request.
3. The Zach worker claims the row atomically through `claim_zach_3d_job`, generates a script and strict JSON scene plan using SBA's `generateWithFallback` provider chain, and pauses the job at `awaiting_review`.
4. The admin reviews/edits the script and scene plan in `/admin/zach-3d`. Approval validates the plan and ensures scene narration still matches the approved script.
5. The worker generates narration through SBA's existing `synthesizeLine` TTS chain, measures the actual audio duration with FFprobe, scales scene/action/effect timings, generates timed captions and adds speaker mouth actions. It reuses SBA's deterministic procedural music and SFX synthesizers (`lib/motion/audio/music.js` and `lib/motion/audio/sfx.js`) to create a ducked music bed and timed impact/whoosh cues without paid media APIs.
6. The worker copies the original Zach engine into an isolated temporary project, writes `generated-plan.json`, runs the original `render.mjs` Playwright/Three.js renderer, and muxes narration with FFmpeg.
7. FFprobe verifies H.264 video, AAC audio, dimensions and duration. The renderer records any unavailable prop/environment substitutions in job metadata. `uploadFinalVideo` stores the final MP4 through SBA's existing storage abstraction and verifies the public URL before the job is marked complete.
8. Temporary workspaces are removed. Failed jobs are retried within the queue's bounded attempt count; stale leases can be reclaimed.

## Database

Apply `supabase/migrations/20261212010000_zach_3d_jobs.sql` to the SBA Supabase project before enabling job creation. It extends SBA's existing `upstream_template_jobs` queue (it does not create a second job table), adds the Zach-only request/review/progress fields, keeps the generic upstream worker from claiming Zach jobs, and adds an atomic Zach-only `SKIP LOCKED` claim function with heartbeat leases and bounded attempts. Existing admin RLS policies are reused.

## Worker automation

The `.github/workflows/zach-3d-worker.yml` workflow processes one queued job per run. It supports manual dispatch and a ten-minute recovery schedule. The admin API also dispatches it after creating a job when `GITHUB_DISPATCH_TOKEN` is configured in the Vercel/server environment. Give that token Actions: write permission on `Florryshine/sbaskills`; set `GITHUB_REPO` only if the repository name differs, and `GITHUB_BRANCH` if the production default branch is not `master`. The scheduled poll remains the recovery path if dispatch is unavailable.

Configure the repository Actions secrets:

- `NEXT_PUBLIC_SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`
- At least one SBA LLM key supported by `lib/llmFallbackChain.js`
- Optional `TTS_ENDPOINT` (otherwise the existing SBA Edge TTS fallback endpoint is used)
- Optional `VIDEO_STORAGE_PROVIDER`, `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME`, and `R2_PUBLIC_BASE_URL` for R2 storage

The workflow installs FFmpeg, the original vendored Playwright/Three.js kit and runs the worker in one-job mode. It does not require a manually started Termux process. If the repository uses a persistent renderer host instead, run `node local-video-renderer/zach-3d-worker.js` there with the same environment; the queue prevents two workers from claiming the same job.

## Local verification

- `npm run test:zach-3d` — contracts, generation pipeline, deterministic action timing, audio alignment, procedural soundtrack generation and production wiring.
- `node scripts/zach-3d-render-smoke.mjs` — real Playwright/Three.js generated-scene render, still-frame inspection, procedural music/SFX mix and FFprobe MP4 verification (requires the kit setup below).
- `bash vendor/claude-animation-skills/kit/setup.sh` — install the original Zach renderer dependencies.
- The original demonstration can still be initialized/rendered with the existing `scripts/animation-engines/upstream-runner.mjs` CLI.
- A production smoke test must submit a new topic, approve its generated script/scene plan, render a real MP4, inspect multiple frames and verify the uploaded audio/video file with FFprobe. Unit/contract tests alone are not proof of a successful production render.

## Boundaries

- No external AI video-generation service is used.
- The original Zach renderer remains the visual engine; the Remotion preview is not used for production output.
- The renderer uses a data-only scene plan and a fixed action/asset vocabulary; generated JavaScript is never evaluated.
- Other SBA animation engines and their routes are outside this implementation.

## Full acceptance run

After the migration is applied and the repository Actions secrets above are configured, manually dispatch `.github/workflows/zach-3d-acceptance.yml`. It submits the exact topic **“What would happen if a human suddenly became ten times stronger?”**, runs the real LLM script/scene preparation, validates the two-character/multi-scene plan, approves it as an automated test harness, invokes the same production worker for TTS/voice assignment/music/SFX/Three.js rendering/storage, downloads the uploaded MP4, verifies codecs/dimensions/FPS/duration/A/V sync, and extracts frames from three different timestamps.

The workflow uploads the final MP4, frame images and a verification manifest as a 14-day GitHub Actions artifact. This is the required proof run; do not treat the fixture smoke test or unit tests as a substitute for it.
