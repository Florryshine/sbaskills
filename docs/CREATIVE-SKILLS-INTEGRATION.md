# SBA Creative Skills Integration Plan

## Objective

Adapt the useful capabilities from three reviewed open-source creative skill projects into SBA's existing production engines. This is an integration, not a wholesale import of three external applications or a replacement rendering stack.

Upstream projects reviewed:
- Nispa Stickman Video: https://github.com/nispa/stickman-video (MIT)
- Code Cartoon: https://github.com/famfamfam/code-cartoon (MIT)
- Motion Graphics Skills: https://github.com/charlie947/motion-graphics-skills (MIT)

Preserve upstream attribution and applicable third-party notices. Reimplement/adapt concepts against SBA's own contracts; do not copy entire unrelated runtimes or pin incompatible dependencies.



## Implementation status (branch `feat/creative-skills-integration`)

- **Stickman alternate style:** implemented in `NispaComicFigure.tsx`; `ben_comic`, `maya_comic`, and `prof_comic` are registered in the existing style map and selected by the existing SceneScript compiler. The existing styles remain unchanged. Bun typecheck and engine regression tests passed. The CI smoke test rendered an actual `ben_comic` MP4 through the production `StickmanVideo` composition (289,800 bytes).
- **Cartoon art treatments:** implemented as optional, deterministic SVG overlays. The storyboard prompt and normalizer accept the selected style; omitted style defaults to `clean`. Cartoon composition bundle and storyboard typecheck passed.
- **Motion Graphics workflows:** added launch, milestone and data-story recipe detection. Recipes steer the existing layout planner and surface only CTA text and numeric points found in the supplied script. Missing CTA or metrics produce warnings; the system does not invent either. Chart values must be numeric values found in the script; random substitute metrics were removed. Motion Graphics composition bundle and workflow/variation tests passed.
- **Music intelligence:** shared local analysis is already merged in master via PR #186. Musical Learning Studio uses its authored beat/section/word timeline and verifies rendered audio; Music Studio 2 analyses existing audio tracks. The Stickman, Cartoon and Motion Graphics compositions already support the shared reactive event contract. Do not rebuild or duplicate this subsystem.
- **Worker regression:** the first full worker suite reached video upload but failed because its in-memory Supabase fake returned a `fake.supabase.co` URL and the test did not stub the storage-verification HEAD request. The test harness now answers that HEAD request locally with the fake renderer's known 4,096-byte output. A rerun is in progress; this is test-only and does not change production storage behavior.
- **Build/release gate:** an earlier preview build passed compilation, type checking and page-data collection. The latest preview build is running. Final full worker regression and latest build must pass before this PR is considered ready to merge. No production migration, worker rollout or deployment is authorized by this plan.

## Existing SBA foundations to preserve

- Stickman: canonical Timeline/SkeletonFrame, existing character styles, face events, visemes, camera, props, environments, image presenter and Remotion renderer.
- Cartoon Studio: existing character DNA, expressions, scene choreography, layouts, props, narration, procedural music/SFX and worker.
- Motion Graphics: existing visual direction catalog, Remotion composition, kinetic typography, captions, charts, particles, transitions, procedural audio and worker.
- Music intelligence: already implemented and merged in PR #186. Reuse `lib/music-intelligence/analysis.cjs`, `lib/music-intelligence/reactivity.cjs`, local `music-analysis/` DSP, worker integrations and the shared Remotion reactive overlay. Do not rebuild this subsystem or create a third music engine.

## Non-negotiable constraints

1. Add capabilities; do not remove, rename or regress existing user-facing features, engines, routes, workers or exports.
2. Keep SBA's existing Remotion/local worker pipeline. No mandatory HyperFrames runtime or second renderer.
3. Free-first and local-first. No paid generation/rendering APIs, hosted video generation or required external AI service.
4. Reuse existing timelines, job queues, storage and asset contracts wherever possible.
5. New visual styles are selectable and opt-in. Existing defaults and saved projects retain their current appearance.
6. Never invent student results, testimonials, metrics, product screenshots or brand claims.
7. Add tests before behavior changes. Run focused tests, relevant worker checks and full build/CI where available.
8. No production migration, worker rollout or deployment without explicit review.

## Delivery plan

### Stage 0 — baseline and integration map

- Inspect current master and all relevant open/merged PRs before changing files.
- Record the actual entry points, render contracts, worker payloads, tests and current defaults for Stickman, Cartoon and Motion Graphics.
- Verify the current merged Music Intelligence interfaces and the consumers that already receive reactive events.
- Inspect upstream skill files, dependencies and licenses. Extract only reusable algorithms, visual recipes and workflow guidance.
- Produce a baseline regression checklist and identify missing integration tests.

Acceptance: a path-by-path integration map with no guessed or stale-branch assumptions.

### Stage 1 — Stickman: second comic visual style

- Add an opt-in `nispa_comic` visual style beside the existing SBA Classic styles.
- Reuse the canonical SBA skeleton/timeline. Build a renderer adapter for the Nispa-style minimalist figure proportions, line weight, joints and expressive pose language.
- Add a bounded pose library for pointing, shrugging, thinking, cheering, crouching, punching, kicking, carrying, sitting, handshake, facepalm, sadness and shock. Map supported poses onto SBA's existing rig; do not introduce a competing timeline.
- Add optional comic effects: speed lines, dust puffs, impact bursts, smear/ghost trails, camera shake accents, title slams and speech bubbles.
- Keep visemes, facial events, captions, camera, props, environments and Image Presenter behavior intact. Define safe fallbacks for unsupported style/pose values.
- Expose style selection at project/character level; retain current style as the default for existing projects.

Acceptance: deterministic frame tests, visual snapshots/contact sheet for both styles, existing Stickman/Image Presenter tests green, and a representative MP4 inspected.

### Stage 2 — Cartoon: Code Cartoon visual language library

- Port selected style recipes into the existing Cartoon Studio visual-direction/asset contracts: pencil/graphite, chalk, notebook, kraft paper, ink, crayon, blueprint, retro halftone and collage.
- Implement styles as renderer-level treatments or SVG/Canvas primitives compatible with the current Remotion composition; no HyperFrames runtime.
- Add optional hand-drawn stroke reveal, texture/hatching, drawn-on paths and restrained transitions.
- Evaluate Three.js-based 3D treatments only where the existing Three.js and asset pipeline can support them without a separate export system.
- Preserve Cartoon character DNA, expressions, choreography, layouts, props, narration, lip sync, procedural music/SFX and current default style.

Acceptance: style contract tests, render tests for representative 2D styles, no change to default output, and a reviewed sample MP4.

### Stage 3 — Motion Graphics: reusable creative workflows

Adapt selected Motion Graphics Skills recipes into the existing SBA engine:
- Product/launch explainer with proof-first storyboard and CTA.
- Animated charts and data reveals using validated source data.
- Milestone/result reveals with traceable, verified metrics only.
- Kinetic typography and word emphasis.
- 3D title treatments where supported by current Remotion/Three.js composition.
- Reel/short-form cut planning and aspect-ratio-safe exports.
- Visual QA: duration, frame rate, first/last frame, safe zones, audio loudness/peak and contact-sheet review.

Use SBA's existing brand configuration, not a parallel brand system. Keep all recipes opt-in and preserve existing Motion Graphics directions and composition behavior.

Acceptance: recipe/schema tests, numeric/source validation, layout-safe tests for 16:9 and 9:16, and reviewed exports.

### Stage 4 — music intelligence integration refinement

PR #186 already provides shared audio analysis and music-reactive events. This stage is refinement only:
- Verify all three target engines consume the shared event contract consistently.
- Improve engine-specific reactions: Stickman action accents, Cartoon motion accents and Motion Graphics kinetic typography/transition accents.
- Keep authored scene timing authoritative. Music events may add bounded visual emphasis but must not silently move narration, scene cuts or timeline events.
- When analysis is missing or low-confidence, render normally with no fabricated beats or energy.
- Do not duplicate DSP or add a new music engine.

Acceptance: tests for event gating, low-confidence/missing-analysis fallbacks and no timeline mutation; sample renders with and without analysis.

### Stage 5 — consolidated quality and release gate

- Run focused tests for Stickman, Cartoon, Motion Graphics and Music Intelligence.
- Run the repository build and applicable worker CI workflows.
- Generate and inspect a representative sample from each visual engine, including audio playback where applicable.
- Confirm no paid services, extra mandatory render stack, schema migration or production worker deployment has slipped into scope.
- Review dependency and licence notices.
- Open one consolidated PR against `master`, with a change map, test evidence, sample render evidence and remaining limitations.

## Implementation sequencing

Work in this order: Stage 0 baseline → Stage 1 Stickman → Stage 2 Cartoon → Stage 3 Motion Graphics → Stage 4 music-reactive refinements → Stage 5 consolidated QA.

Do not call a stage complete based on source edits alone. Each stage requires tests and an inspected output. If the repository connector cannot run code or render media, report that limitation explicitly and leave runtime acceptance pending rather than claiming it passed.
