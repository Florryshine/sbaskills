# SBA Animation Studio

## Independent admin destinations

- `/admin/story-motion` — Story Motion 2D.
- `/admin/stick-figure` — Stick Figure 2D.
- `/admin/zach-3d` — Zach-style 3D.
- `/admin/story-animation` remains as a compatibility redirect to Story Motion 2D.

Each route locks its workspace to one engine. No cross-engine tabs or shared visual controls are rendered. The engines retain their own visual implementation and Remotion/Canvas runtime. Shared production services may be connected later only through explicit contracts.

## Story Motion 2D

- Composition: `StoryAnimationVideo`.
- Project contract: `lib/story-animation/schema.mjs`.
- Editable scene JSON, timing, captions, animated environments and procedural character actions.

## Stick Figure 2D

- Admin workspace: `/admin/stick-figure`; production API: `/api/admin/stick-figure`.
- Visual renderer: the original SBA Canvas 2D stick rig in `public/story-animation/stick-figure/`, not the separate Ben/Maya/Prof Stickman engine.
- Topic/question/story/script/explanation → validated narration script → validated JSON scene plan → human approval → Nigerian-English TTS → measured scene timing and captions → procedural music/SFX → Canvas/Playwright render → H.264/AAC MP4 → SBA storage.
- Jobs reuse `upstream_template_jobs` with an isolated `claim_stick_figure_job()` RPC. The generic upstream worker is explicitly excluded from Zach 3D and Stick Figure jobs.
- The job-driven preview renders the generated scene plan with the same character rig and scene compositor used by the production worker. The original hand-authored preview remains the fallback sample.
- v1 limits: vertical 9:16, 30 FPS, 20–120 seconds, 720p or 1080p. Narration and the deterministic music/SFX bed are generated locally/by existing SBA services; no paid video-generation API is used.
- Finished MP4s are verified, uploaded through `uploadFinalVideo`, and registered as a Knowledge Asset, Content Asset and primary Media File. Social auto-publishing is off by default.

## Zach-style 3D

- Source rig modules: `remotion/story-animation/zach3d/`.
- Uses the existing Three.js dependency.
- Includes procedural human model, material/texture system and IK animation helpers.
- Registered as Remotion composition `SBAZach3DPreview`.

## Production completion boundary

These are independent visual workspaces and previews, not yet one-click production generators. Each still needs its own topic-to-script and scene adapter, narration/audio integration, audio synchronisation, automatic render/export, R2 output handling, Supabase project/job metadata and failure recovery. Do not mark an engine production-ready until its complete topic-to-MP4 flow is tested independently.

## Future studios

Template Studio and Mixed Visual Studio are separate future destinations. Templates will only be selectable after their adapter can produce a valid output. Mixed Visual orchestration may combine compatible engines through their interfaces. The existing SBA Whiteboard engine is not part of the new Mixed Visual examples or this new-engine scope; it remains untouched as a separate, already-established SBA engine.

## Tests

Run `npm run test:story-animation`.

## Licensing

Adapted Stick Figure and Zach-style 3D source modules retain the upstream MIT license. See `remotion/story-animation/zach3d/LICENSE-MIT.txt`.


## Template Studio

- Admin destination: `/admin/template-studio`.
- The catalog contains thirteen styles from the `artemnovitckii/claude-animation-skills` upstream (vendored in full): Kurzgesagt, Dan Koe, Breakdown, Graph, Map Route, Low-Poly, Minecraft, Minimalistic Graphics, Anthropic, PS2, Roblox, Sims and Vox.
- Existing SBA Whiteboard is deliberately excluded and remains untouched.
- Catalog metadata records each template's intended use and compatible engine targets.
- The current gallery produces local animated SVG/CSS visual previews from a user-entered topic. It does not call a paid generation API.
- All thirteen are enabled for finished-video production through their original upstream renderers: the render workers run each skill's own `build.py`/HyperFrames pipeline (GSAP/Three.js, vendored under `vendor/claude-animation-skills`), then upload through the existing R2 video storage. The Remotion gallery remains a topic-aware preview, not the production renderer.
- The upstream scripts use Python, Node, FFmpeg and (for some styles) Three.js/WebGL/HyperFrames; those builders are wired into the SBA render workers via `buildUpstreamTemplate`, with the GSAP bundle vendored at `kit/vendor/gsap.min.js` so no setup step is needed at render time. The Remotion gallery remains a preview.
- Test with `npm run test:template-studio` or `npm run test:story-animation`.


## Template Studio

- Admin route: `/admin/template-studio`.
- Template registry: `lib/template-studio/catalog.mjs`.
- Animated Remotion renderer: `remotion/template-studio/TemplateStudioVideo.jsx`.
- Live preview UI: `components/template-studio/TemplateStudio.jsx`.
- Eight available visual renderers: Kurzgesagt-inspired flat-vector science, Dan Koe-inspired branching line art, Breakdown exploded layers, Graph animated data line, Map Route journey line, Low-Poly geometric story scene, Minecraft-inspired block build, and Minimalistic Graphics progressive bars.
- Each preview is rendered through Remotion Player at 1920×1080, 30 FPS. The selected topic is passed into the visual composition.
- The existing SBA Whiteboard is intentionally excluded.
- Template cards describe the visual direction and intended use. They do not imply that a template is production-ready.

### Production readiness

The eight visual renderers are animated preview implementations. They are not yet complete topic-to-MP4 production adapters. Production readiness remains false until topic-to-script/scene planning, narration, audio synchronisation, render/export and failure handling are implemented and independently tested for each compatible engine target. Keep generation disabled until then.


## Stage 3 — Mixed Visual Studio

Route: `/admin/mixed-visual-studio`.

The orchestration contract lives in `lib/mixed-visual-studio/orchestrator.mjs`. It accepts an ordered segment manifest and validates:
- at least two distinct supported engines are used;
- segment IDs are unique and narration, titles and durations are valid;
- optional templates exist and are compatible with the selected engine;
- the existing SBA Whiteboard is never an eligible engine.

Each planned segment receives a stable engine adapter ID, optional visual adapter ID, order, duration and explicit pending status. The result is a deterministic hand-off manifest for the future topic-to-scene planner and render coordinator.

### Current boundary

Stage 3 currently validates and emits the orchestration manifest; it does not combine engine output into a finished MP4. Story Motion, Stick Figure and Zach-style 3D still require complete independent production pipelines. Template previews are also not production adapters. The Mixed Visual Studio therefore labels its output as plan-only and non-renderable rather than presenting a false production-ready control.

The admin workspace is an integration surface for testing the contract with a generated segment manifest. It is not intended as a student-facing manual scene assembly workflow. The eventual user experience remains topic-to-finished-video, with scene planning and engine routing performed automatically.
