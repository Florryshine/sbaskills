# Camera-Directed Animation Engine — Phase 2

## Scope

Phase 2 turns the Phase 1 GLB scene foundation into a timed character-animation runtime. It is local-first: no paid AI animation API, cloud video generator, or hosted rig service is required.

## Runtime

- `lib/character-engine/rig-animation.js` discovers humanoid bones from common Mixamo/Rigify-style names.
- It maps hips, spine, chest, neck, head, shoulders, upper/lower arms, hands, thighs, shins and feet where present.
- Matching embedded GLB clips (Idle, Walk, Run, Wave, Talk, etc.) can be selected for timed cues.
- When no matching clip exists, deterministic procedural rotations provide gait, arm gestures, wrist waving, head nod/tilt, sitting and reactions.
- Common morph targets for blinking, smiling, frowning, surprise and mouth/jaw opening are driven from facial and speech state.
- The canonical project scene stores the action timeline; the editor does not keep a separate animation-only state.

## Studio workflow

1. Import a self-contained `.glb` character.
2. Inspect its mesh, skeleton, embedded clips and morph targets.
3. Add the model to the scene without replacing existing characters.
4. Select a character and add a timed action cue.
5. Set cue start and duration; expression cues also accept a facial-expression value.
6. Preview the scene using the canonical scene resolver.

## Current action vocabulary

Idle, walk, run, wave, point, present, nod, shake, talk, surprise, confusion, cheer, laugh, sit, stand, turn, lookAt and expression cues.

## Known limitations

- Bone mapping is heuristic; arbitrary proprietary skeletons may not map correctly. Universal automatic rigging and full retargeting are not included yet.
- Procedural motion is a reusable baseline, not a replacement for professionally authored animation libraries. Embedded model clips usually produce better character-specific motion.
- The action editor currently targets the first scene; multi-scene editing is a later phase.
- Narration alignment, audio mixing, final Remotion composition registration and the production local-worker render queue remain later work.
- IndexedDB assets are browser/device-local. Cross-device sharing and a managed cloud asset library are later work.

## Tests

Run `npm run test:character-engine`.

The contract suite covers project validation, parser/camera behavior, timed expression cues, GLTF bone discovery, procedural gestures, facial morph targets and locomotion cue boundaries.
