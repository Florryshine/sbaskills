# SBA Stickman Studio

A web studio that generates narrated, stickman-presented educational short videos —
now with **Image Presenter Mode**: the presenter stands beside real, retrieved images
and points at what it explains.

## Modes

| Mode | What it does |
|------|--------------|
| **Classic** | Talking stickman explainer — presenter, title, word-synced captions (no images). |
| **Image Presenter — single** | One hero image; presenter beside it, pointing; Ken Burns drift. |
| **Image Presenter — comparison** | Two **independently retrieved** images side by side (e.g. *Arteries vs Veins*). Labels each image, points at the left one while explaining it, switches pointing direction to the right one, highlights differences (active panel glows, inactive dims). |
| **Image Presenter — sequential** | Multi-image process explanation. The planner decides which image belongs at each point in the narration and the panel swaps per scene. |
| **Image Presenter — labels** | Keyword/label-driven explanation without images. |

The planner (LLM) decides the mode automatically from the topic (or a pasted script),
and decides per subject whether a **diagram** or a **photo** fits better.

## Pipeline

```
topic / script
  └─ planner (LLM) ──► mode + scenes + independent image queries per subject
  └─ image retrieval ──► web search per subject → download → dimension probe
  │                      → VLM relevance validation → retry next candidate →
  │                      (fallback: AI-generated diagram)
  └─ narration ──► per-scene TTS → durations → word timings → caption chunks
  └─ timeline ──► title card, scene windows, word/caption timing, audio offsets
  └─ render ──► headless Chromium runs THE SAME engine as the browser preview,
                 frame-perfect deterministic export → ffmpeg → MP4 (h264 + aac)
```

Key property: `renderFrame(ctx, W, H, project, timeline, t)` is a **pure function of
time**, shared verbatim by the in-browser live preview and the headless MP4 export —
what you preview is exactly what renders.

## Presenters & gestures

Presenters: **Professor** (glasses + bow tie), **Doc** (stethoscope), **Coach** (cap),
**Scout**.

Gestures: point-left, point-right, point-up, point-down, explain, think, surprised,
neutral, wave, idle — with smooth blending, breathing, talk animation driven by word
timing, and **true directional pointing**: the arm, finger, and gaze are aimed at the
actual image panel the scene is about.

## Formats

9:16 (1080×1920), 16:9 (1920×1080), 1:1 (1080×1080) — layout is solved per format and
mode: image panels, presenter zone (spotlit, never covering panels), caption zone,
title card.

## Run

```bash
npm install
node scripts/setup-assets.js   # one-time: fonts + sample-project images (+ path fixups)
npm start                      # → http://127.0.0.1:3000
```

Requirements: `z-ai` CLI on PATH (`npm i -g z-ai-web-dev-sdk`), `ffmpeg`/`ffprobe`,
Chromium (via the `playwright` npm dependency), internet access for the one-time
asset download.

```bash
node scripts/smoke.js   # full health / project / MP4 verification
```

## First-run assets (what git does not carry)

Git carries only source and the sample projects' `project.json` + `timeline.json`.
Fonts, images and narration audio are downloaded/restored on demand by
`scripts/setup-assets.js`:

- **Fonts** — Poppins (SIL OFL) fetched from the `google/fonts` repository into
  `public/fonts/`. Required for faithful rendering.
- **Sample images** — each project image is re-downloaded from the `sourceUrl`
  recorded in its `project.json`.
- **Audio paths** — `project.json`/`timeline.json` record absolute audio paths from
  the machine that generated them; the script repoints them at this clone.
- **Narration WAVs** — opt-in with `--audio` (needs the `z-ai` CLI); after
  re-synthesizing, use *Re-sync* in the Studio (or `POST /api/projects/:id/rebuild`)
  to rebuild caption timing against the new audio.

`--force` re-downloads everything. Regenerating projects from scratch needs no
setup at all — generation fetches its own assets.


## Studio UI

- Create: mode tabs, topic **or** pasted script, format, presenter, theme, speed.
- Generation log (planner → images → validation → TTS → timeline).
- Live canvas preview with play/seek — same engine as export.
- Scene editor: narration, gesture (per scene), highlight target, label, image swap
  (re-fetch with a new query, or paste a custom image URL), caption preview.
- Re-sync (regenerates TTS + timeline after edits) and **Render MP4**, then preview
  and download.

## API

| Endpoint | Purpose |
|---|---|
| `POST /api/generate` | `{topic|script, mode:auto|single|comparison|sequential|labels|classic, format, presenter, theme, speed}` → jobId |
| `GET /api/jobs/:id` | job status + log (+ `projectId`) |
| `GET /api/projects` / `GET /api/projects/:id` | list / load |
| `PUT /api/projects/:id` | save edits |
| `POST /api/projects/:id/images/:slot/refetch` | replace an image with a new query (search + VLM validation) |
| `POST /api/projects/:id/images/:slot/custom` | replace an image from a URL |
| `POST /api/projects/:id/rebuild` | re-synthesize changed narration + rebuild timeline |
| `POST /api/projects/:id/render` | headless render → `render/final.mp4` |
| `GET /api/projects/:id/video` | the MP4 |

## Storage

`projects/<id>/project.json` (fully editable plan), `assets/` (images + per-scene
WAV), `timeline.json`, `render/final.mp4`.

## Sample projects

Plans and timelines are committed; their images (and narration, with
`setup-assets.js --audio`) are restored on first run, and the rendered MP4s are
not kept in git — render any of them via the Studio UI or
`POST /api/projects/:id/render`.

| Project | Mode | Format | Verifies |
|---|---|---|---|
| The human heart explained | single | 9:16 | single-image layout, pointing, captions |
| Arteries vs veins | comparison | 9:16 | two independent retrievals, side-by-side, labels, pointing direction change, difference highlighting |
| Plant cell vs animal cell | comparison | 16:9 | same in landscape |
| Photosynthesis | sequential | 1:1 | per-scene image selection (leaf → light reaction → Calvin cycle) |
| How the human heart works | sequential | 9:16 | longer multi-stage explainer |
| Why the sky is blue | classic | 9:16 | classic-mode regression |

## Notes & limits

- Word-level caption timing is estimated (length + punctuation weighting scaled to
  measured scene audio) — accurate for normal speech, not a forced aligner.
- Rate limits: generation jobs are serialized server-side and TTS retries with
  backoff on 429s.
- Retrieved images keep their own embedded labels; the studio adds its label pill at
  the panel edge.
