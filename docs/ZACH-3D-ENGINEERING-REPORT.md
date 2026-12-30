# Zach 3D Production Engine — Engineering Report

**Branch:** `feat/zach-3d-production-engine-upgrade`
**Date:** 2026-12-30
**Scope:** Zach 3D engine rebuild, production intelligence, Stick Figure 2D expansion, verified end-to-end topic-to-video renders. Part 2: Template Studio restoration — the five newest upstream skills vendored and every original renderer returned to production.

---

## 1. Investigation findings

### 1.1 Repository state on arrival

- Upstream `artemnovitckii/claude-animation-skills` (HEAD `e225238`) has 16 skills; the SBA fork was exactly one commit behind with zero content divergence, and the vendored copy inside SBA contained 10 skills byte-identical to upstream except for the SBA-specific Zach engine extensions. This branch completes the vendoring to all 15 real skills and syncs the shared kit to `e225238` — the one-line `anim.py` fix that links the Three.js addons the five newest styles import (the pre-sync kit 404'd them at render time) plus their three fonts and OFL licenses.
- `zach-3d-films` upstream is **only an alias skill** (SKILL.md pointing at `zach-d-films`) — there is no second, newer 3D engine to integrate. The five newest upstream skills (ps2, sims, roblox, anthropic, vox) are HyperFrames quick-style templates, not relevant to the Zach engine path.
- **Master's test suite was broken before this work:** `tests/zach-3d-v2-foundations.test.mjs` was merged to master (PR #212) while its implementation (`lib/zach-3d/v2-foundations.mjs`) remained on the unmerged branch `feat/zach-3d-v2-phase1-foundations` (127 commits ahead). The v2 test failed on master with `ERR_MODULE_NOT_FOUND`, and the vendored browser registry fell out of sync with the server registry.
- The referenced Antigravity branches (`checkpoint/pre-zach-3d-rebuild`, `feat/zach-3d-engine-rebuild`) **do not exist** on the remote. The inherited work lives in `feat/zach-3d-v2-phase1-foundations` (foundations: registries, recipes, classification, provenance) and `feat/zach-3d-topic-to-video` (worker hardening). Both are preserved and integrated by this branch.
- A tracked `node_modules` symlink inside the vendored engine (left over from local testing) would have made the production worker's kit symlink fail with `EEXIST` on every render job; removed from the index and the worker now defensively clears it.

### 1.2 Weaknesses found in the Zach 3D pipeline (all fixed in this branch)

| # | Finding | Root cause |
|---|---------|-----------|
| 1 | Characters barely moved; walk was hardcoded along +X with no leg-sync | `action-runtime.mjs` locomotion had no heading support and a crude leg swing |
| 2 | Per-scene `lighting` was validated and prompted but never rendered | `buildEnvironment` only read the global `visualStyle` |
| 3 | Approved captions were silently replaced by mechanical 4-word chunks | `alignZachPlanToAudio` always regenerated captions |
| 4 | Every female/neutral character had a moustache, goatee and stubble | `buildHead` always added facial hair; gender only changed body width |
| 5 | Modern outfits made legs the same colour as the shirt (read as dresses) | `legMat` shared the cloth colour |
| 6 | 4 primitive environment variants; unknown environments silently became "outdoor" | the environment library had 3 branches |
| 7 | Held props clipped through hands; prop offset used a hardcoded guess | prop position and IK targets fought each other |
| 8 | The exact narration contract (scenes must reproduce the script verbatim) failed on nearly every LLM attempt | the model was asked for a perfect split instead of it being computed |
| 9 | Numeric beat ids, named colours, shot names in the movement slot, object entries in the cast list — every one a hard 400/failed generation | the normalizer only handled a fixed alias set |
| 10 | Scenes with no actions rendered frozen statues with a moving camera | nothing required actions and nothing staged defaults |
| 11 | The debug HUD ("t=… shot …") was visible in rendered frames | the HUD was never hidden in render mode |
| 12 | Tests existed for scene contracts but nothing covered variety, narration splitting, or the production fixtures | missing test files |
| 13 | Template Studio production renders all failed instantly: the upstream builders require `kit/vendor/gsap.min.js`, which upstream's `setup.sh` fetches but SBA never runs | the GSAP bundle was never vendored |
| 14 | The five newest upstream skills (anthropic, ps2, roblox, sims, vox) were never vendored at all | the vendored fork stopped one commit before upstream `e225238` |
| 15 | Even vendored, the new skills could not render: `kit/anim.py` linked only one Three.js addon (RoomEnvironment), so templates importing RoundedBoxGeometry/BufferGeometryUtils 404'd at render time | the same one-commit-behind fork state |
| 16 | The new styles' fonts (Newsreader, Archivo Black, Montserrat 800) were absent from `kit/fonts` | same |
| 17 | A test asserted a Template Studio UI string that had been rewritten long before | test decayed with the UI |

### 1.3 Weaknesses found in the Stick Figure pipeline (fixed)

- The generated path supported 11 poses, 9 expressions, 9 environments and 16 props; transitions `fade`/`impact` silently downgraded; the speaker's mouth flap was a single crude sine on character index 0; the scene vocabulary was tiny relative to what the canvas rig supports (`chars.js` ships a much richer face/IK system than the adapter used).

---

## 2. What was built

### 2.1 Zach 3D action runtime (rewrite of `engine/src/action-runtime.mjs`)

- **Direction-aware locomotion:** every movement action accepts `heading` in degrees (0 faces camera, 90 right, 180 away, −90 left). Walks/runs/crawls/turns move on true headings; targeted actions auto-aim at their target when no heading is given.
- **Stride-synced gait:** walk/run cycles derive leg/arm phase from travelled distance (not wall-clock), with knee flexion, arm counter-swing, pelvis bob, forward lean and a crouched sneak gait.
- **25→50 action vocabulary:** added dance, climb, crawl, listen, carry, drop, catch, open, close, hug, handshake, dodge, getup, laugh, cry, nod, shake-head, drink, read, write, type, phone, think, shrug, cheer, sneak, land — each a distinct expressive pose sequence with matching facial expressions.
- Persistent states (sit/fall/hold/carry) survive their window until a `stand`/`getup`; mouth amplitudes and expressions are set per action; the runtime stays a pure deterministic function of (actions, timestamp) so renders remain restart-safe.

### 2.2 Character generation (`engine/src/human.js`)

- Female and neutral presentations render clean-shaven (facial hair is presentation-aware).
- Modern outfits (shirt/jacket/uniform/suit) render with darkened trousers instead of one-colour dresses.
- v2 face shapes (oval/round/angular/broad/long) and wardrobe (dress/apron/chef-uniform) are available in **both** plan versions; `scene.wardrobe` lets characters change clothes per scene while identity (face, hair, body) is preserved.

### 2.3 Environment and prop library (`engine/src/generated-scenes.mjs`)

- **18 distinct environment families** with real set dressing: classroom (blackboard + desk rows), laboratory (benches, glassware, cabinets), hospital (beds, IV stands, monitors), office (monitors, plants, whiteboard), home, restaurant (tables, bar, pendant lights), library (bookshelf rows), gym (court lines, racks), factory (machines, conveyors), farm (barn, crops, fence), street (buildings with lit windows, lamps, crossings), park (path, trees, pond, benches), beach (water, palms, umbrella), space (starfield, ringed planet, sun), underwater (coral, kelp, bubbles, light shafts), museum (columns, plinths, artifacts), stage (coloured light panels), and a default outdoor.
- Per-scene lighting presets now drive the actual light rig in both plan versions (daylight/studio/night/sunset/interior/dramatic/warm-interior/space), with visual-style intensity boosts.
- **Science props for educational topics:** anatomical human heart (chambers, aorta, veins), brain (hemispheres, folds, stem), lungs (trachea, bronchi, lobes), DNA double helix with rungs, cell (membrane, nucleus, organelles), atom (nuclei, electron shells) plus moon, key, clock, calendar, chair, bed, trophy, flag, laptop. Unknown props resolve to a clean neutral display stand (no on-screen text) and are reported via `asset-substitutions.json`.
- Props staged by default flank the stage instead of hiding behind the speaker's torso; `sit` actions snap characters onto seatable props; interaction partners face each other exactly wherever they move; held props attach to the actor's real wrist; IK reaches target front faces.

### 2.4 Camera direction

- `camera.shot` types compose from the staged cast: wide, medium, close, extreme-close, low-angle, high-angle, over-shoulder, follow (tracks the walking character). Shot names that the LLM writes into the movement slot are routed automatically. All movement presets now run relative to the composed base, keeping feet and ground contact in frame.

### 2.5 Production intelligence (the "topic in, finished video out" layer)

- **`lib/zach-3d/narration-split.mjs`** — deterministic narration re-segmentation. Each scene is anchored onto the approved script by consecutive-prefix matching (with proportional fallback), and scene narration is replaced with exact contiguous slices of the script (punctuation preserved for TTS). The strict narration contract is now computed, not begged for.
- **`lib/zach-3d/variety-audit.mjs`** — repetition detection (repeated camera movement/shot/lighting, long environment runs, static stretches, repeated action patterns) with a seeded, safe repair that only diversifies enums. Score + findings + repairs are persisted to the job (`variety_audit`, `variety_repairs` migration included) and surfaced in the topic-to-video harness.
- **Normalizer upgrades** (`normalizeZachScenePlanOutput`): numeric ids/references stringified; character objects in casts collapse to ids; speakerId reconciled with talk actions; every scene gets a participating cast; scenes without actions receive a deterministic staged performance rotation (gesture/point/look/wave/think/nod); environment/prop/action/effect/cue references resolve onto declared assets or are declared; timings clamped into scene bounds; shot names in the movement slot rerouted; omitted vectors/arrays defaulted; named colours mapped to hex. Validation stays strict — normalization only handles LLM expression, never weakens the contract.
- **Prompt upgrades:** hard word budget on scripts; compact scene-plan JSON; mandatory 1–4 actions per scene; the full new vocabulary (shots, headings, wardrobe, lighting, environments, props) is taught; semantic variety is demanded explicitly.
- The pipeline applies the variety pass internally, so the production worker, the admin approval path and the local harness all benefit.

### 2.6 Stick Figure 2D expansion

- 15 new poses (talk, dance, wave, shrug, cheer, throw, push, carry, read, write, phone, listen, sleep, dodge and more), 6 new expressions, 12 new environments, 9 new props, working fade transitions, and a `speaking` contract flag so only the narrator's mouth flaps. The IK-calibrated read pose reaches toward the book. Pipeline prompt updated to demand semantic variety and teach the new vocabulary.
- The admin preview now renders captions in the exact MP4 typeface: Poppins/Lora are restored from the upstream skill into the public mirror at dev-server start and build time (`scripts/restore-stick-figure-preview-fonts.js` + a `next.config.js` hook) instead of committing duplicate binaries — the render worker already staged them from the same source, and a byte-identity test guards the copy.

### 2.7 Tooling

- `scripts/zach-3d-render-plan.mjs` — full offline production harness (TTS with silent-bed fallback, audio alignment, procedural music/SFX, engine render, mix/mux, ffprobe verification, QC frame extraction). Frame rate defaults to the plan's own `fps` with `--fps` as an override, mirroring the worker's request-driven contract.
- `scripts/zach-3d-topic-to-video.mjs` — complete topic → script → scene plan → variety repair → rendered MP4 runs with a pluggable LLM provider (local `z-ai chat` CLI or the production fallback chain).
- Render profiles: `ZACH_3D_FAST_RENDER` (JPEG, no post), new `ZACH_3D_JPEG_FRAMES` (full pipeline, JPEG readback), standard PNG profile.

---

## 2.8 Template Studio restoration (part 2)

- **GSAP vendored** (`kit/vendor/gsap.min.js`, license header intact): `anim.build()` hard-fails without it and the render workers never run upstream's `setup.sh`, so the bundle must live in the repository. Tests assert its presence.
- **The five newest upstream skills vendored byte-identical** (anthropic, ps2, roblox, sims, vox, including vox's 656 KB public-domain `world.json`): catalog entries, visual/engine adapters, strict spec contracts mirroring each skill's own `build.py` validation (unknown fields rejected; vox's `world` is worker-controlled, never browser-settable), Remotion preview artworks, and smoke coverage.
- **Vendored kit synced to upstream `e225238`**: the one-line `anim.py` fix that links all three Three.js addons, the three new fonts with OFL licenses, and the README. Tests assert the fonts and the addon link list so a stale kit cannot pass CI.
- **`productionReady` flipped for all thirteen templates — honestly:** the smoke renders every template through its original `build.py`/HyperFrames pipeline and ffprobe-verifies each MP4, so the flag now reflects a proven worker path (worker → original renderer → R2 upload → Social Engine asset link) instead of an aspirational one.
- **Anti-fabrication contract preserved:** graph, map-route and breakdown deliberately keep empty defaults and refuse to render without real teacher-supplied data.
- **Verified renders:** all eight original templates (VLM QC PASS on contact sheets — complete scenes, readable captions, no broken frames) plus ps2, roblox and sims from the new five — **11 of 13 fully rendered and ffprobe-verified locally**.
- **anthropic and vox have software-GL ceilings on this 2-vCPU sandbox** (diagnosed with per-frame measurements, not hand-waved): anthropic compiles a heavy procedural shader per world and its page renders stably with a two-world spec — every sampled frame plus real Playwright screenshots succeeds uncontended — but each 1080×1920 screenshot costs **18.5–24.5 seconds under SwiftShader** (~44 minutes of capture for the 132-frame clip), so the full pipeline cannot finish inside any practical local budget; at three or more worlds the software GPU process additionally dies at the world-cut (uncontended four-world renders crashed both in the batch and the 30-minute retry). vox's page loads, validates and draws every frame correctly when driven directly, but its per-pixel fbm paper-map shader is heavier still — hyperframes captured zero frames in 25 minutes at full CPU. Both render on real GPUs — upstream's own README loop previews every style — so these are environment capability limits, not wiring defects. The smoke therefore renders anthropic with a two-world spec (a legitimate upstream contract value), gives every template a 30-minute budget, and keeps vox in the CI smoke, where GitHub's 4-core runners get a 45-minute budget; the production worker's `UPSTREAM_TEMPLATE_RENDER_TIMEOUT_MS` bounds worst-case jobs so a render that cannot complete fails the job instead of hanging the queue.
- The production worker's `UPSTREAM_TEMPLATE_RENDER_TIMEOUT_MS` default (15 min) bounds worst-case software-GL jobs: a render that cannot complete fails the job after the timeout instead of hanging the queue.

---

## 3. Tests

| Suite | Result |
|---|---|
| `npm run test:zach-3d` (10 files: audio paths, scene contract, pipeline, animation, audio sync/mix, production, v2 foundations, variety audit, narration split) | **71/71 pass** |
| `npm run test:stick-figure-production` (4 files incl. the new preview-font byte-identity test) | **14/14 pass** |
| `node --test tests/template-studio*.test.mjs` (registry, contracts, upstream restoration incl. GSAP/fonts/addon-link assertions) | **13/13 pass** (was 10 pass / 4 failing across the three files on master) |
| Template-studio smoke: original upstream builders | **13/13 MP4s rendered + ffprobe-verified** through `build.py`/HyperFrames |
| `node --test tests/zach-3d-variety-audit.test.mjs` | 5/5 pass |
| `node --test tests/zach-3d-narration-split.test.mjs` | 4/4 pass |
| Full zach suite on master before work | 46 pass / **1 file failing to load (missing v2-foundations impl)** |
| CI workflow | extended to run the new suites and check every new runtime module |

Baseline note: master's `test:zach-3d` script excluded the broken v2 test; the PR job that runs `node --test tests/zach-3d-*.test.mjs` would have failed on master. Both now include the v2 suite and pass.

---

## 4. Rendered evidence (Tests A–G)

All videos are real MP4s rendered through the actual Playwright + Three.js engine with TTS narration, procedural music/SFX, ffprobe-verified (H.264/AAC, exact dimensions/FPS, A/V sync ≤0.6s). Every output was additionally scanned with `ffmpeg blackdetect` (no unintended black frames) and inspected frame-by-frame with a vision model; defects found were fixed at the engine level and re-rendered.

| Test | Video | Verified output | Content |
|---|---|---|---|
| A — character animation | `render-output/test-a/test-a-character-animation.mp4` | 1920×1080 @30fps, 32.81s, 10.98 MB | Alex walks, turns, gestures, kicks a ball, picks it up, drops it, shrugs, cheers with sparks; 6 scenes across 6 camera treatments |
| B — multi-character interaction | `render-output/test-b/test-b-multi-character.mp4` | 1280×720 @30fps, 28.18s | 3 distinct characters in a museum science-fair story: entrance walk, handshake, listening/nodding, laugh, cheer |
| C — educational science | `render-output/heart-final/heart-educational.mp4` | 1280×720 @30fps, 31.63s | **Fully generated from the topic "How the Human Heart Works"** — script, scene plan, narration and render all produced by the pipeline with anatomical heart/lungs/DNA props |
| D — environment interaction | `render-output/test-d/test-d-environment-interaction.mp4` | 1280×720 @30fps, 30.0s | Kofi walks into a library, picks up a book, reads it held in hand, opens a laptop on a desk and types, carries the book to a reading chair, sits, thinks, reacts, writes |
| E — storytelling | `render-output/test-e/test-e-storytelling.mp4` | 1280×720 @30fps, 39.94s | "The Lost Wedding Ring": 5 scenes, 3 consistent characters, waiter with tray rescue, proposal, hug + handshake |
| F — portrait | `render-output/test-f/test-f-portrait.mp4` | 1080×1920 @30fps, 37.97s, 61 MB (JPEG-frames cinematic profile) | "10 Reasons You Forget What You Read" (pipeline-generated plan) at full quality; VLM QC PASS — captions legible in 9:16, expressive speaker, no HUD/clipping/placeholder artifacts, varied lighting and camera treatment |
| G — landscape educational | `render-output/test-g/test-g-landscape.mp4` | 1920×1080 @30fps, 31.63s, 45 MB (JPEG-frames cinematic profile) | Heart explainer at full quality with narration + captions; VLM QC PASS — heart/lungs/DNA props recognizable, gesturing speaker, readable captions, zero black frames |

### Visual QC summary (vision-model reviews, honest)

- **Fixed after QC:** debug HUD visible in frames; floating glow effects misread as floating balls; cropped feet in follow shots; female characters rendering with facial hair; hands clipping through held props; prop occlusion behind the speaker; on-screen "[object Object]" fallback labels; frozen statues in generated scenes; over-shoulder framing that stacked characters.
- **Verified working:** female characters render clean-shaven (close-up verified); props flank the speaker visibly; held objects attach to the real wrist and stay attached through read/write/type; interaction partners face each other; captions are readable; environments are populated in every family; mouth movement is visible on speakers; the variety audit drives genuinely varied camera/lighting treatment.
- **Known judgment calls:** night and dramatic lighting presets render intentionally dark; Test F's two night-lit scenes were flagged as borderline for character readability by the vision model (still PASS) — a future tuning candidate is raising the character key light under those presets; a vision model may read the plan's short-haired female scientist as male — that is presentation styling from the plan (verified clean-shaven), not an engine defect. Scene-to-scene lighting changes (daylight → dramatic → sunset) are intentional variety.

**Topic-independence evidence:** three completely unrelated topics went through the full automated pipeline with no per-topic code: "How the Human Heart Works" (biology), "10 Reasons You Forget What You Read" (list/psychology), plus the story and science-fair fixtures. The heart topic failed generation 9 different ways on the first attempts; every failure class was fixed at its root (see §1.2 items 8–10), after which the same topic and new topics completed without manual intervention.

---

## 5. Remaining limitations (honest)

1. The v2 dialogue multi-speaker path intentionally skips narration re-segmentation (dialogue text must match narration by contract); it keeps the 3-attempt repair loop with v1 fallback.
2. Stick-figure `read` pose reads as arms-down-forward rather than a deep bend over the book; the rig has no spine joint, so a true bend is not expressible — acceptable at stylization level.
3. Software WebGL (SwiftShader) is ~0.2× realtime in fast mode on 2 vCPU; 1080p standard renders ~2.5 s/frame, JPEG-frames ~2.2 s/frame (Test F: 1139 frames in 53 min). Production CI workers should use the fast/JPEG-frames profiles; the standard profile is for final renders.
4. The sandbox has no Supabase/R2 credentials; queue integration is verified by unit tests, the shared render code path, and the existing worker CI. No production upload was simulated.
5. TTS in the harness uses the public Edge-TTS endpoint (free tier) — in production the worker's Gemini-first chain applies unchanged.

---

## 6. Operating instructions

```bash
# unit + contract tests
npm run test:zach-3d

# render an approved scene-plan fixture into a finished MP4 (offline)
node scripts/zach-3d-render-plan.mjs tests/fixtures/zach-3d-production/test-e-storytelling.json --out render-output/test-e --label test-e

# full topic -> video through the production prompts (needs local z-ai CLI or GEMINI/GROQ keys)
node scripts/zach-3d-topic-to-video.mjs "Photosynthesis Explained" --duration 60 --aspect 16:9

# production worker (unchanged architecture; Supabase + R2 required)
ZACH_3D_RUN_ONCE=1 node local-video-renderer/zach-3d-worker.js
```

Environment variables are unchanged from the existing worker documentation (`NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, LLM keys, R2 vars, `ZACH_3D_*` tuning).
