# Camera-Directed Animation — Phase 1: 3D Asset and Scene Runtime

## Goal

Move the already-existing Three.js studio from a single imported character demo toward a reusable scene that is driven by the canonical SBA project contract.

## Implemented in this phase

### Canonical project integration

- The Three.js preview now initializes from `sampleProject()` and `normalizeProject()`.
- Playback evaluates the active scene with the shared `evaluateScene()` resolver.
- The Three.js camera receives the canonical solver's world-space position, target and focal value.
- Character placements in the project cast are applied to their corresponding Three.js actor containers.
- The sample project duration is derived from the project scene duration instead of a separate hardcoded 20-second constant.

### Reusable character assets

- Multiple GLB characters can be imported into one Three.js scene without replacing previously imported characters.
- Each actor receives a stable per-scene ID and a separate Three.js container.
- Imported models are fitted to a consistent target height and placed independently.
- Each imported character gets its own `AnimationMixer`; its first embedded GLB animation is played independently.
- GLTF inspection reports mesh names, bone names, morph-target names and embedded animation clip metadata.
- Character removal affects the current scene only; saved source assets remain in the local library.

### Reusable environments and props

- GLB environments are fitted and referenced by asset ID in the canonical scene's environment descriptor.
- GLB props are imported as separate objects in a dedicated scene group.
- Prop placements are stored in the canonical project as transform descriptors (position, Y rotation and scale).
- Props can be removed from the active scene without deleting their saved source assets.

### Local asset library

- IndexedDB supports `character`, `environment` and `prop` asset kinds.
- Each saved upload receives a unique asset ID, so files with the same name no longer overwrite each other.
- Reopening a saved asset preserves its source asset reference in the project.
- No files are uploaded to a hosted generation or rendering provider.

## Architecture boundary

- Three.js/GLTFLoader remains the primary geometry renderer.
- `lib/character-engine/schema.js` is the serialisable project contract.
- `lib/character-engine/resolve.js` is the shared deterministic scene evaluator.
- `lib/character-engine/three-runtime.js` adapts loaded GLTF models to Three.js actor/prop containers.
- The SVG/2.5D Remotion renderer is not used as the primary 3D runtime.
- Existing SBA video engines remain untouched.

## Known limitations — not Phase 1 completion claims

- The studio currently edits one active scene; a multi-scene storyboard editor is a later phase.
- Imported characters play their first embedded animation clip. Animation selection, retargeting, procedural gesture mapping and clip blending belong to Phase 2.
- The imported GLB environment currently replaces the active environment rather than providing multiple environment layers in the same scene.
- Props are stored with transforms, but there is not yet a drag/rotate/scale gizmo or a character-object interaction system.
- Asset records are local to the browser/device. A cross-device/shared asset library is a later optional storage phase.
- Camera and action authoring UI is still basic; Phase 3 provides the full scene builder and camera director.
- The existing browser recording output remains WebM. Production MP4/Remotion integration is not claimed by this phase.

## Phase 1 verification requirements

- Existing camera timeline tests pass.
- Canonical project schema tests pass, including prop/environment asset references.
- GLTF inspector tests pass.
- Next.js build passes.
- Browser test with at least two distinct rigged GLB characters, one GLB environment and two props confirms that all assets coexist and playback still drives the canonical camera.
