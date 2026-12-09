# SBA Story Animation Studio

## Included engines
1. **Story Motion 2D** — SBA's editable scene/character/caption animation system.
2. **Stick Figure 2D** — adapted Canvas 2D rig, procedural environments, shot choreography, transitions and caption timing from the MIT-licensed Florryshine fork of `claude-animation-skills`.
3. **Zach-style 3D** — adapted procedural 3D human rig, materials, procedural textures, pose controls and two-bone inverse kinematics from the same MIT-licensed fork. The preview scene is an original educational solar-system explainer, not the upstream weapons demonstration.

## Independent admin destinations
- Story Motion 2D: `/admin/story-motion`
- Stick Figure 2D: `/admin/stick-figure`
- Zach-style 3D: `/admin/zach-3d`

Each engine has its own page and preview surface. The old combined `/admin/story-animation` route redirects to Story Motion 2D. Existing SBA engines, including the established Whiteboard Animation Studio, are not replaced or modified.

## Stick Figure 2D
- Original source modules are served from `public/story-animation/stick-figure/`.
- Uses Canvas 2D at 1080×1920 / 30 FPS.
- Includes the upstream pirate-eye-patch demonstration scene, shot timing, camera transforms, illustrated environments, character rig, transitions and word-timed captions.
- Preview runs in a local iframe and loops without external services.
- The source demonstration's narration audio is not bundled into this preview.

## Zach-style 3D
- Source rig modules: `remotion/story-animation/zach3d/`.
- Uses Three.js already installed in SBA.
- Includes the original procedural human model, generated material/texture system and IK animation helpers.
- Adapted into a cinematic educational solar-system preview with a speaking presenter, animated planets, stage lighting, camera drift and gestures.
- Registered as Remotion composition `SBAZach3DPreview`.

## Story Motion
- Composition: `StoryAnimationVideo`
- Project contract: `lib/story-animation/schema.mjs`
- Includes scene timing, captions, animated environments, and procedural character actions.

## Current test boundary
All three modes have browser previews. Stick Figure and Zach-style 3D currently demonstrate their own sample scenes; the JSON editor still controls Story Motion only. MP4 export, audio/TTS integration, word alignment, persistence, and worker publishing are not yet connected for the new studio.

## Tests
Run `npm run test:story-animation`.

## Licensing
The adapted Stick Figure and Zach-style 3D source modules retain the upstream MIT license. See `remotion/story-animation/zach3d/LICENSE-MIT.txt`.
