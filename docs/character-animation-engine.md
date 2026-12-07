# Camera-Directed Character Animation Engine

Owner: Shiney Brain Academy. Free, self-hosted toolchain only (React + SVG +
Remotion + ffmpeg + Supabase). No Runway / Kling / Pika / paid AI video APIs.

## Principle

```
CHARACTER + ENVIRONMENT + ACTIONS + CAMERA DIRECTION + TIMELINE = ANIMATION
```

A project is pure JSON. The same JSON drives the visual editor preview, the
Remotion in-browser player and the worker render, so preview == output.

## Architecture

```
lib/character-engine/            shared, dependency-free engine core
  schema.js    project schema, normalisation, validation, sample project
  camera.js    shot presets (wide…extreme close-up, OTS, high/low, two-shot),
               keyframed camera tracks, easing, 2.5D pinhole projector
  actions.js   action library (walk, run, wave, point, present, nod, shake,
               talk, reactSurprise/Confused, cheer, laugh, sit/stand, turn),
               continuous pose blending, deterministic blink scheduling
  face.js      parametric facial expressions (brow, eyes, mouth) + saccades
  resolve.js   project + scene + t -> full render state (single evaluation path)
  parse.js     plain-text directing script -> executable project JSON
  index.js     public entry point

remotion/character-engine/
  world.js                  environment + character rig -> world primitives
  CharacterEngineVideo.jsx  projects primitives through the directed camera,
                            depth-sorted SVG painting, billboarded faces,
                            overlays (arrows/formula/title), captions,
                            transitions (fade/wipe/zoomThrough)

remotion/Root.jsx             CharacterEngineVideo composition registration
app/admin/character-animation/  visual editor studio page
app/api/admin/character-animation/  job CRUD + deterministic script parsing
local-video-renderer/character-worker.js  Remotion render worker
sql/20261201_character_animation_jobs.sql  Supabase migration
```

## Camera system

Shots are positioned relative to a target (a named set piece — board, desk,
door, window, experiment — or a character). The camera tracks moving targets
continuously, and consecutive shots blend for ~0.9s so cuts feel like an
operator repositioning instead of a slideshow. Per-shot overrides: `zoom`,
`zoomTo` (drift), `panTo`, `angle`, `radius`, `height`, `ease`.

Example track (the classic classroom brief):

```json
"camera": [
  { "do": "shot", "shot": "wide",    "at": 0,  "dur": 4 },
  { "do": "shot", "shot": "medium",  "at": 4,  "dur": 3, "target": "teacher1" },
  { "do": "shot", "shot": "closeUp", "at": 7,  "dur": 3, "target": "teacher1" },
  { "do": "shot", "shot": "medium",  "at": 10, "dur": 3, "target": "board" }
]
```

## Directing script format

```
SCENE 1:
Duration: 10 seconds.
Environment: Classroom.
Character: Teacher 1.

0-3 seconds:
Wide camera shot.
Teacher stands beside the chalkboard.

3-6 seconds:
Camera moves closer.
Teacher raises the right hand.

6-10 seconds:
Medium shot.
Teacher points towards the chalkboard.
```

Parsing is deterministic (keyword-based, no LLM). Lines nothing matched are
returned in `unparsed` and surfaced in the editor instead of being dropped.

## Rendering pipeline

1. Admin writes/parses/edits a project in `/admin/character-animation`.
2. POST `/api/admin/character-animation` validates + queues a job in the
   `character_animation_jobs` table.
3. `character-worker.js` (on the existing worker fleet) claims the job,
   bundles `remotion/index.js` once, renders `CharacterEngineVideo` at the
   project's resolution/orientation (16:9, 9:16, 1:1 × 720p/1080p), uploads
   the MP4 to the `character-animations` storage bucket and completes the job.

### Manual setup (once)

- Run `sql/20261201_character_animation_jobs.sql` in Supabase.
- Create a **public** `character-animations` storage bucket.
- Start the worker: `node local-video-renderer/character-worker.js`
  (needs `SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY`).

## Extending

- New environment: add a theme + geometry in `remotion/character-engine/world.js`
  and register the id in `ENVIRONMENTS` (schema.js) and the editor labels.
- New action: add it to `ACTIONS` (schema.js), an envelope case in
  `actions.js` and a rig response in `world.js`.
- New shot: add a preset in `SHOT_PRESETS` (camera.js).

## Deliberately not used

No external AI video services. AI (already in the platform via
`lib/llmFallbackChain.js`) may later draft *scripts*; the animation itself is
always produced by this engine.
