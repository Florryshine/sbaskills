# SBA Template Studio

## Scope

Template Studio is a separate admin destination at `/admin/template-studio`. It is a visual-template catalogue and preview workspace. It is not a new animation engine and does not replace the engine that renders a production video.

The existing SBA Whiteboard is deliberately excluded. It remains untouched and is not a selectable template in this studio.

## Included templates

| Template | Intended engine | Visual adapter |
| --- | --- | --- |
| Kurzgesagt | Story Motion 2D | flat-vector-orbits |
| Dan Koe | Story Motion 2D | editorial-line-art |
| Breakdown | Zach-style 3D | exploded-view |
| Graph | Story Motion 2D | data-graph |
| Map Route | Zach-style 3D | map-journey |
| Low-Poly | Zach-style 3D | low-poly-scene |
| Minecraft | Zach-style 3D | voxel-world |
| Minimalistic Graphics | Story Motion 2D | minimal-line-art |

## Adapter contract

`lib/template-studio/catalog.mjs` is the source of truth for:
- template identity, description and intended use;
- one visual preview adapter per template;
- intended production engine and its Remotion composition identifier;
- explicit adapter compatibility lists;
- production status.

The preview renderer lives in `remotion/template-studio/TemplateStudioVideo.jsx`. All thirteen options render through a dedicated template-specific branch in that composition. The preview branches are 2D Remotion/SVG artwork; they are gallery mock-ups, not the production renderer. Production MP4s come from each skill's own original `build.py`/HyperFrames renderer, run by the render workers through `buildUpstreamTemplate`.

## Current implementation boundary

- All thirteen styles are selectable and have animated topic-aware previews.
- Every style maps to an intended production engine and a named visual adapter.
- Tests verify all thirteen mappings, supported adapter lists, and the exclusion of Whiteboard.
- Production generation runs each skill's original upstream renderer (`buildUpstreamTemplate`): the worker stages the skill's own HTML/GSAP/Three.js builder in an isolated workspace, renders a real MP4, ffprobe-verifies it, uploads it through the existing R2 video storage and links the Social Engine content asset. The required GSAP bundle is vendored at `kit/vendor/gsap.min.js` so workers never depend on a setup step.
- The smoke test (`npm run smoke:upstream-template-studio`) renders every template through its original builder and verifies each MP4's duration and size; it is the production evidence for these templates.
- The vendored kit is byte-identical to upstream `e225238`: `kit/anim.py` links every Three.js addon the templates import (RoomEnvironment, RoundedBoxGeometry, BufferGeometryUtils — the pre-e225238 fork linked only the first, which 404'd the five newest styles at render time), and the three fonts those styles use (Newsreader, Archivo Black, Montserrat 800, with their OFL licenses) ship in `kit/fonts`. Tests assert the fonts and the addon link list so a stale kit cannot pass.

## Shared services

When production integration is implemented, templates may use shared script, narration, audio-sync, asset, rendering, R2 export and Supabase metadata services. They must not share or overwrite engine-specific visual configuration.

## Tests

Run `npm run test:template-studio` or `npm run test:story-animation`.


## Restored upstream template implementations

The original eight upstream quick-skill implementations now live beside the already-restored Stick Figure and Zach 3D engines under `vendor/claude-animation-skills/skills/`. Each template retains its original `SKILL.md`, `build.py`, and `template.html`. The shared kit, font binaries, setup scripts, and licence are shared from the existing `vendor/claude-animation-skills/kit/` and repository root rather than duplicated.

The upstream quick skills render with HyperFrames: the 2D skills use GSAP, while Breakdown, Map Route, Low-Poly and Minecraft use Three.js. Run `bash vendor/claude-animation-skills/kit/setup.sh` on a compatible worker to install the renderer dependencies and fetch GSAP. The restored setup is not automatically run during deployment.

`lib/template-studio/upstream-runtime.mjs` resolves a known Template Studio ID to its original source files and provides a shell-safe process bridge to its upstream `build.py`. This bridge is an execution primitive, not proof of production readiness: worker/job orchestration, topic-to-spec generation, audio/narration integration, R2 upload, Supabase tracking/retries, and end-to-end topic-to-MP4 verification remain separate work. All eight templates therefore remain `productionReady: false`.


## Original upstream MP4 production path

The production connection now uses the vendored upstream renderer itself—not the Remotion gallery preview:

1. The admin selects one of the eight templates, enters an SBA library title, and edits its original renderer JSON spec in Template Studio. The title does not synthesize or rewrite the source scene; several upstream skills depict specific prebuilt visual stories, so the spec/caption data must match the chosen visual.
2. `POST /api/admin/template-studio` authenticates with `requireAdminApi()`, validates the template-specific spec and creates a durable `template_render_jobs` row linked to a Knowledge Asset.
3. `local-video-renderer/template-studio-worker.js` claims jobs through `claim_template_render_job()`, runs the original `skills/<id>/build.py` and `kit/anim.py`, and lets HyperFrames render the original HTML/GSAP/Three.js composition.
4. The worker verifies the MP4 with ffprobe, uploads it through `lib/storage/videoStorage.js` (Supabase by default; R2 when `VIDEO_STORAGE_PROVIDER=r2` is configured), and registers it as a draft in `content_assets` + `media_files`.
5. The admin UI polls job status, links to the finished MP4, and allows failed jobs to be retried.

### Deployment requirements

- Apply `supabase/migrations/20261210090000_template_studio_upstream_render_jobs.sql` before enabling the production queue.
- Configure `NEXT_PUBLIC_SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` as GitHub Actions repository secrets.
- The scheduled worker workflow is `.github/workflows/template-studio-upstream-render.yml`; it checks the queue every five minutes and runs only when jobs are waiting.
- Configure the R2 secrets and `VIDEO_STORAGE_PROVIDER=r2` to store output in the configured R2 bucket. If not configured, the existing storage abstraction uses Supabase Storage.
- The worker needs Node 24, Python 3.12+, FFmpeg/ffprobe, Chromium, HyperFrames, GSAP and Three.js. The workflow installs the original upstream kit with its setup script.
- Graph requires supplied numeric values and Map Route requires supplied destination/distance/time facts. The spec validator rejects missing evidence instead of inventing data.
- The original quick-skill renderers produce short, silent 9:16 visual clips. Narration, voice synchronisation and longer lesson assembly are not part of this first production connection.

### Verification gates

- `npm run test:upstream-animation-restoration` covers source restoration and the new template-specific spec contracts.
- `npm run smoke:upstream-template-studio` runs all eight original builders, verifies each output with ffprobe and saves MP4/contact-sheet artifacts.
- `.github/workflows/template-studio-upstream-smoke.yml` runs that real-render smoke test and uploads all eight MP4s as a workflow artifact.
- Do not change `productionReady` to true until the all-template smoke workflow passes and at least one production queue job has been rendered, uploaded, and confirmed in the SBA content library.

## Topic-to-Video production (2027-01)

Template Studio is now a genuine topic-to-video engine, not just a spec
renderer. Two production modes share one queue (`template_render_jobs`):

- **mode `spec`** — the original single-clip render from a hand-edited spec
  JSON (unchanged behaviour).
- **mode `topic`** — the engine develops the whole video from a topic:
  1. `lib/template-studio/topic-planner.mjs` writes the narration script
     (LLM with a deterministic fallback) and splits it into scenes sized to
     the requested duration.
  2. A per-scene template spec is generated by a dedicated writer for each
     of the 13 templates (kurzgesagt lines, breakdown labels, graph values
     from real script numbers or honest word counts, map-route learning
     journey, PS2 mission card, Sims skill gain, Vox headline map, …).
     Every generated spec passes the same `validateUpstreamTemplateSpec`
     the renderer uses, so a planned scene always renders. Data-driven
     templates never invent statistics.
  3. Each scene is narrated (TTS) and rendered by the original upstream
     renderer; clips are extended to their narration (last-frame clone),
     concatenated, mixed with narration + a music bed and validated with the
     shared output gate (codecs, dimensions, duration, black frames).
  4. Formats: 9:16 native, 1:1 square crop, 16:9 blurred-fill.

The `template_id` check constraint now allows all 13 catalog templates
(previously only the original 8 — queuing anthropic, ps2, roblox, sims or vox
failed with a 500). See migration `20270101080000_template_studio_topic_video.sql`.

Tests: `npm run test:template-studio-topic-video` (all 13 planners produce
valid renderable specs deterministically; a real assembly pipeline test).
