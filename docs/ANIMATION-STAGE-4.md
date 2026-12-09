# Stage 4 — Production Integration & Release

Stage 4 turns the independent studios into verified topic-to-finished-video pipelines. The existing SBA Whiteboard is explicitly out of scope and must remain untouched.

## Acceptance contract

`lib/story-animation/production/readiness.mjs` defines the production gate for Story Motion 2D, Stick Figure 2D and Zach-style 3D. Each engine must provide independently verifiable evidence for all of these stages:

1. Topic to script.
2. Script to engine-specific scenes.
3. Narration generation.
4. Audio synchronisation.
5. Engine render.
6. Valid MP4 export.
7. Upload to R2 and successful retrieval verification.
8. Supabase job/project metadata persisted.
9. Failure recovery and retry behaviour.

Evidence must include a `status: "passed"` and a non-empty proof reference. A Remotion Player preview, a plan manifest, or a disabled generation button is not production evidence. Readiness is evaluated per engine; one engine passing must not enable another.

## Implementation boundary

This commit establishes and tests the fail-closed acceptance gate only. It does not claim that any engine has completed the pipeline or that production generation is enabled. The next implementation work must connect the existing engine worker(s) and shared storage/job infrastructure to this contract, then prove a real topic-to-MP4 run. Do not add a second storage implementation: reuse `lib/storage/videoStorage.js` and inspect the existing worker/job contracts before wiring them.

## Tests

Run `npm run test:animation-production-gate`.
