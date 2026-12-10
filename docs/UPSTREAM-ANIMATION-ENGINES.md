# Restored upstream animation engines

The original Stick Figure and Zach-style 3D skill source is vendored at `vendor/claude-animation-skills/` with the upstream MIT license. SBA previews and the independent `stickman-engine/` remain unchanged.

## Stick Figure 2D

- Skill: `skills/stick-figure/SKILL.md`
- Complete build orchestrator: `skills/stick-figure/engine/make.sh`
- Starter project (script, captions, web scenes, procedural audio/SFX): `skills/stick-figure/engine/template/`
- Local Kokoro TTS, optional ElevenLabs TTS, word alignment and Playwright/FFmpeg renderer: `skills/stick-figure/engine/tools/`
- Local voice setup kit: `kit/setup.sh` and `kit/package.json`

Requirements: Node, Python 3.9+, FFmpeg, Playwright Chromium, and the local voice dependencies/models installed with `bash vendor/claude-animation-skills/kit/setup.sh --voice` (one-time model download, about 1 GB). Kokoro is the free/local voice path; ElevenLabs is optional and needs the user's own key. Copy the template to a writable project directory, replace `script.json` and `web/shots.js`, then run `bash vendor/claude-animation-skills/skills/stick-figure/engine/make.sh <project-directory>`. The finished MP4 is written into that project directory.

## Zach-style 3D

- Full skill: `skills/zach-d-films/SKILL.md`
- Procedural human, props, materials, textures, animation and shot choreography: `skills/zach-d-films/engine/src/`
- Browser entrypoint and renderer: `skills/zach-d-films/engine/index.html` and `render.mjs`
- Caption utility: `captions.py`

The renderer starts a loopback-only HTTP server, drives the scene with Playwright Chromium, and pipes rendered frames to FFmpeg for H.264 MP4. It requires Node, Three.js, Playwright and Chromium; set `GL=swiftshader` for software WebGL where needed. The original setup guide's important dependency link must be preserved: after copying `engine/` into a writable project folder, create `project/node_modules` as a symlink to `vendor/claude-animation-skills/kit/node_modules` (Windows: use a directory junction). From the project directory, run `node render.mjs video silent.mp4 30`. For narration, use the included `kit/words.py` to create word timings, `captions.py` to generate caption timing data for `src/shots.js`, then mux the voice into the rendered video with FFmpeg as specified in the upstream skill. The upstream renderer outputs silent video by design.

## SBA integration boundary

This restores the upstream skill instructions, starter projects, full source modules, build/render scripts, local setup kit and MIT license. It does not claim the upstream CLIs are already wired to SBA's Supabase job queue, R2 upload or retry/lease lifecycle. A separate SBA adapter must connect topic/script/scene planning, narration, rendering, R2 upload and job metadata before either engine is labelled production-ready. Story Motion and the existing SBA Stickman engine remain independent.

Upstream: `Florryshine/claude-animation-skills`, forked from `artemnovitckii/claude-animation-skills`.
