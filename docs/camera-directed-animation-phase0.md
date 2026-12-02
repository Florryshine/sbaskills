# Camera-Directed Animation — Phase 0 Consolidation

## Purpose

This branch is the single integration line for the camera-directed animation engine. It consolidates the real Three.js foundation from PR #162 with the reusable, renderer-independent directing logic developed on `feat/character-animation-engine`.

It is intentionally based on `feat/camera-animation-timeline-phase2`, not `master`, because that branch contains the actual GLB-capable Three.js studio and the existing camera-timeline/IndexedDB foundation.

## Canonical architecture

### Primary 3D runtime

- `app/admin/camera-animation` is the canonical studio route.
- Three.js + GLTFLoader is the primary geometry renderer.
- GLB character and environment imports remain local-first.
- `lib/camera-animation/timeline.js` remains the legacy camera-keyframe utility during migration; it must not become a second project format.
- Browser WebM capture is a preview/export fallback only, not the final production rendering architecture.

### Shared animation project contract

The canonical serialisable project contract is now `lib/character-engine/schema.js`.

The engine core adopted from Mistral is renderer-independent:

- `schema.js`: project, character, scene, action, camera, duration and validation contracts.
- `parse.js`: deterministic directing-script parser. Unrecognised instructions are returned for review, not silently discarded.
- `camera.js`: camera shot solving, target resolution, interpolation and projection math.
- `actions.js`: deterministic time-based character action evaluation.
- `face.js`: expression and facial-state evaluation.
- `resolve.js`: one deterministic scene-evaluation path.
- `index.js`: public engine-core entry point.

These modules describe *what happens* in a scene. They do not prescribe how the scene is drawn. The next integration step is to make the Three.js preview consume this evaluated state.

### Renderer boundary

The procedural SVG/2.5D renderer in Mistral's `remotion/character-engine` is not the primary 3D renderer and is deliberately not copied into this branch. Do not add a second character-rendering system or replace imported GLB geometry with SVG primitives.

The existing SBA Remotion/local-worker fleet remains the intended final export path. It must be proven to render the same Three.js scene deterministically before being used for production exports. The current browser MediaRecorder path is not a substitute for this verification.

## Consolidation rules

1. One canonical studio route: `/admin/camera-animation`.
2. One canonical project schema: `lib/character-engine/schema.js`.
3. One deterministic scene evaluator: `lib/character-engine/resolve.js`.
4. Three.js renders actual imported geometry; engine-core modules provide time-based state.
5. No wholesale merge of Mistral's duplicate studio page, duplicate APIs, SVG renderer, or duplicate job system.
6. Preserve the Three.js GLB import, IndexedDB library, lighting, camera inspection and existing SBA animation engines.
7. No paid video-generation or hosted rendering dependencies. Optional AI story writing is a later, isolated authoring aid; rendering and directing must remain deterministic and local.
8. No production SQL migration or storage bucket setup is required by this consolidation branch.

## Phase 0 changes

- Created from `feat/camera-animation-timeline-phase2` (the PR #162 Three.js foundation).
- Adopted the renderer-neutral project schema, camera solver, action evaluator, facial evaluator, scene resolver and deterministic parser from `feat/character-animation-engine`.
- Added contract tests for default project validation, output dimensions, multi-character script parsing, deterministic scene evaluation and camera shot solving.
- Kept Mistral's 2.5D Remotion renderer and duplicate studio/API routes out of the primary architecture.

## Known limitations after Phase 0

- The Three.js page still uses its original fixed 20-second preview and legacy camera keyframes; it has not yet been wired to the canonical project schema.
- The current GLB loader replaces one character at a time and one environment at a time. Multi-character GLB scene composition is not complete.
- Imported model animation selection/retargeting and custom gestures are not complete.
- Browser-local IndexedDB assets are not yet a cross-device library.
- Narration, music, SFX, storyboard generation and MP4 worker rendering are not yet integrated end-to-end.
- The parser is deterministic and keyword-based, not a natural-language understanding system.

## Phase exit criteria

Phase 0 is complete only when:

- The contract tests and existing camera timeline tests pass in CI.
- The branch builds without breaking existing SBA engines.
- The project schema and renderer boundary are documented and stable.
- No duplicate renderer or competing studio route is introduced.

Phase 1 will connect the canonical project contract to the Three.js scene runtime and expand the asset system to multiple reusable characters, environments and props.
