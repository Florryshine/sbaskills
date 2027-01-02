// Mixed Visual Studio — production adapters.
//
// Each adapter renders ONE segment of a mixed-engine video as a complete MP4
// (1080x1920, 30 FPS, H.264 + AAC narration) using the engine's real
// production renderer:
//   motion-graphics -> Remotion MotionGraphicsVideo (in-process bundle+render)
//   story-motion    -> Remotion SBAStoryAnimation (in-process bundle+render)
//   stick-figure    -> the original upstream Canvas renderer (Playwright)
//   zach-3d         -> the original upstream Three.js renderer (Playwright)
// The worker generates narration first (shared narration timeline), measures
// it, renders each segment, then concatenates + mixes + validates the final
// video. Whiteboard is deliberately not an adapter.

import { cp, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const UPSTREAM_STICK = path.join(ROOT, 'public/story-animation/stick-figure');
const UPSTREAM_STICK_FONTS = path.join(ROOT, 'vendor/claude-animation-skills/skills/stick-figure/engine/template/web/fonts');
const UPSTREAM_STICK_TOOLS = path.join(ROOT, 'vendor/claude-animation-skills/skills/stick-figure/engine/tools/render.js');
const UPSTREAM_ZACH = path.join(ROOT, 'vendor/claude-animation-skills/skills/zach-d-films/engine');
const KIT_MODULES = path.join(ROOT, 'vendor/claude-animation-skills/kit/node_modules');
const ZACH_FIXTURE = path.join(ROOT, 'tests/fixtures/zach-3d-generated-plan.json');

export const MIXED_SEGMENT_DIMS = { width: 1080, height: 1920 };
export const MIXED_SEGMENT_FPS = 30;

function run(command, args, cwd, env = process.env, timeoutMs = 15 * 60 * 1000) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd, env, stdio: 'ignore', shell: false });
    let settled = false;
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      finish(new Error(`${command} timed out after ${timeoutMs}ms`));
    }, timeoutMs);
    timer.unref?.();
    const finish = (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      error ? reject(error) : resolve();
    };
    child.once('error', finish);
    child.once('close', (code) => code === 0 ? finish() : finish(new Error(`${command} exited with code ${code}`)));
  });
}

async function writeNarrationAssets(segmentDir, narrationFile, narrationSeconds) {
  // Remotion segments resolve narration through the bundle's public dir.
  // The shared fonts (registerMotionFonts) must be available there too, so
  // link the repo's font directory into the segment public dir.
  const publicDir = path.join(segmentDir, 'public');
  await mkdir(publicDir, { recursive: true });
  const fontsLink = path.join(publicDir, 'fonts');
  await rm(fontsLink, { recursive: true, force: true }).catch(() => {});
  await symlink(path.join(ROOT, 'public', 'fonts'), fontsLink, process.platform === 'win32' ? 'junction' : 'dir');
  const name = 'narration.wav';
  const normalized = path.join(publicDir, name);
  await run('ffmpeg', [
    '-y', '-v', 'error', '-i', narrationFile,
    '-ar', '48000', '-ac', '2', '-c:a', 'pcm_s16le', normalized,
  ], segmentDir, process.env, 120000);
  return { publicDir, src: `static:${name}`, seconds: narrationSeconds };
}

// ---------------------------------------------------------------------------
// Remotion helper shared by the motion-graphics and story-motion adapters.
async function renderRemotionSegment({ compositionId, inputProps, publicDir, output, onProgress }) {
  const { bundle } = await import('@remotion/bundler');
  const { selectComposition, renderMedia } = await import('@remotion/renderer');
  const entryPoint = path.join(ROOT, 'remotion', 'index.js');
  const serveUrl = await bundle({ entryPoint, publicDir });
  const composition = await selectComposition({
    serveUrl, id: compositionId, inputProps, timeoutInMilliseconds: 120000,
  });
  await renderMedia({
    composition: { ...composition, width: MIXED_SEGMENT_DIMS.width, height: MIXED_SEGMENT_DIMS.height },
    serveUrl, codec: 'h264', outputLocation: output, inputProps,
    concurrency: Math.max(1, Math.min(4, Number(process.env.MIXED_RENDER_CONCURRENCY || 2))),
    ...(onProgress ? { onProgress } : {}),
  });
  return output;
}

// ---------------------------------------------------------------------------
// motion-graphics adapter: the exact production composition, one scene plan
// derived from the segment narration, narration baked in.
export async function renderMotionGraphicsSegment({ segment, narrationFile, narrationSeconds, workDir }) {
  const { buildCreativeDirection } = await import('../motion/direction-engine.js');
  const { alignMusicPlan } = await import('../motion/production.mjs');
  const { wordsFor } = await import('../motion/estimate.js');

  const spec = buildCreativeDirection({
    scriptText: segment.narration,
    topic: segment.title,
    maxScenes: 3,
    intensity: 'balanced',
  });
  const scene = spec.scenes[0];
  scene.durationSeconds = Number(narrationSeconds.toFixed(3));
  const segmentDir = path.join(workDir, segment.id);
  await mkdir(segmentDir, { recursive: true });
  const audio = await writeNarrationAssets(segmentDir, narrationFile, narrationSeconds);

  const inputProps = {
    spec: {
      direction: spec.direction,
      scenes: [scene],
      musicPlan: alignMusicPlan(spec.musicPlan, [scene]),
      title: segment.title,
      seed: spec.seed,
    },
    musicReactivity: null,
    audio: {
      musicUrl: null, musicVolume: 0,
      narration: { [scene.id]: { audioUrl: audio.src, durationSeconds: Number(narrationSeconds.toFixed(3)), words: wordsFor(segment.narration, narrationSeconds) } },
      sfx: {}, narrationVolume: 1,
    },
    orientation: '9:16',
    subtitles: false,
    brandLine: 'Shiney Brain Academy',
  };
  const output = path.join(segmentDir, 'segment.mp4');
  await renderRemotionSegment({ compositionId: 'MotionGraphicsVideo', inputProps, publicDir: audio.publicDir, output });
  return { path: output, seconds: narrationSeconds, engine: 'motion-graphics' };
}

// ---------------------------------------------------------------------------
// story-motion adapter: SBAStoryAnimation project built from the narration.
const STORY_ACTIONS = ['idle', 'look', 'bounce', 'grow', 'wave', 'walk', 'point'];
const STORY_MOODS = ['wonder', 'curious', 'hope', 'brave', 'happy', 'serious'];
const STORY_VISUALS = ['soil', 'roots', 'rain', 'sprout', 'sunrise', 'classroom', 'city', 'abstract'];

export async function renderStoryMotionSegment({ segment, narrationFile, narrationSeconds, workDir }) {
  const { normalizeStoryProject, storyDurationInFrames } = await import('../story-animation/schema.mjs');
  const segmentDir = path.join(workDir, segment.id);
  await mkdir(segmentDir, { recursive: true });
  const audio = await writeNarrationAssets(segmentDir, narrationFile, narrationSeconds);

  // Split the narration into 1-3 story scenes across the measured time.
  const sentences = String(segment.narration).split(/(?<=[.!?])\s+/).map((s) => s.trim()).filter(Boolean);
  const packs = [];
  const per = Math.max(1, Math.ceil(sentences.length / 3));
  for (let i = 0; i < sentences.length; i += per) packs.push(sentences.slice(i, i + per).join(' '));
  const weights = packs.map((p) => p.split(/\s+/).length);
  const totalWeight = weights.reduce((a, b) => a + b, 0) || 1;
  const scenes = packs.map((narration, index) => {
    const duration = Math.max(1.5, (weights[index] / totalWeight) * narrationSeconds);
    return {
      id: `s${index + 1}`,
      duration: Number(duration.toFixed(2)),
      location: segment.title.slice(0, 40),
      narration,
      caption: narration.split(/\s+/).slice(0, 6).join(' ').toUpperCase().slice(0, 80),
      action: STORY_ACTIONS[index % STORY_ACTIONS.length],
      mood: STORY_MOODS[index % STORY_MOODS.length],
      visual: STORY_VISUALS[index % STORY_VISUALS.length],
      audio: audio.src,
    };
  });
  const project = normalizeStoryProject({
    title: segment.title.slice(0, 100),
    orientation: '9:16',
    scenes,
    characters: [{ id: 'learner', name: 'Learner', color: '#f6c945' }],
  });
  const inputProps = { project };
  const output = path.join(segmentDir, 'segment.mp4');
  await renderRemotionSegment({ compositionId: 'SBAStoryAnimation', inputProps, publicDir: audio.publicDir, output });
  return { path: output, seconds: narrationSeconds, engine: 'story-motion' };
}

// ---------------------------------------------------------------------------
// stick-figure adapter: deterministic scene plan + the original Canvas
// renderer (Playwright), narration muxed onto the silent render.
const STICK_ENVIRONMENTS = ['classroom', 'library', 'laboratory', 'office', 'home', 'city', 'street', 'nature', 'park', 'stage', 'abstract'];
const STICK_POSES = ['talk', 'point', 'think', 'wave', 'celebrate', 'idle'];

function environmentFor(text, index) {
  const t = String(text).toLowerCase();
  if (/read|book|study|librar|note/.test(t)) return 'library';
  if (/class|teacher|school|lesson|jamb|exam/.test(t)) return 'classroom';
  if (/lab|science|experiment|chemis|biolog|physic/.test(t)) return 'laboratory';
  if (/work|job|office|career/.test(t)) return 'office';
  if (/home|house|family|parent/.test(t)) return 'home';
  if (/city|town|market|street|lagos|abuja/.test(t)) return 'city';
  if (/tree|natural|grass|farm|garden/.test(t)) return 'nature';
  return STICK_ENVIRONMENTS[index % STICK_ENVIRONMENTS.length];
}

export async function renderStickFigureSegment({ segment, narrationFile, narrationSeconds, workDir }) {
  const { validateStickFigureScript, validateStickFigureScenePlan, STICK_FIGURE_ENVIRONMENTS, STICK_FIGURE_POSES, STICK_FIGURE_EXPRESSIONS } =
    await import('../stick-figure/scene-contract.mjs');

  // Script: split narration into 4+ beats (sentences, then clauses).
  let beats = String(segment.narration).split(/(?<=[.!?])\s+/).map((s) => s.trim()).filter(Boolean);
  if (beats.length < 4) {
    beats = String(segment.narration).split(/(?<=[,;:—])\s+|\s+(?=and|then|so|because)\s+/i).map((s) => s.trim()).filter(Boolean);
  }
  if (beats.length < 4) beats = [segment.narration, ...Array(3).fill(segment.narration).map((n, i) => n.split(/\s+/).slice(i * 3, i * 3 + 6).join(' ') || n.slice(0, 40))];
  const script = validateStickFigureScript({
    title: segment.title.slice(0, 60),
    hook: beats[0].slice(0, 60),
    narration: segment.narration,
    beats: beats.map((narration, index) => ({
      id: `beat-${index + 1}`,
      narration,
      visualIntent: `Scene ${index + 1}: ${environmentFor(narration, index)} visual`,
    })),
  }, Math.max(20, Math.ceil(narrationSeconds) + 10));

  const request = { aspectRatio: '9:16', fps: 30, durationSeconds: Math.max(20, Math.ceil(narrationSeconds) + 10) };
  const sceneCount = script.beats.length;
  const weights = script.beats.map((b) => b.narration.split(/\s+/).length);
  const totalWeight = weights.reduce((a, b) => a + b, 0) || 1;
  let cursor = 0;
  const rawScenes = script.beats.map((beat, index) => {
    const duration = Math.max(1, (weights[index] / totalWeight) * script.estimatedDurationSeconds);
    const start = cursor;
    cursor += duration;
    return {
      id: `scene-${index + 1}`,
      start: Number(start.toFixed(2)),
      end: Number(cursor.toFixed(2)),
      narration: beat.narration,
      visualIntent: beat.visualIntent,
      environment: STICK_FIGURE_ENVIRONMENTS.includes(environmentFor(beat.narration, index)) ? environmentFor(beat.narration, index) : 'abstract',
      transition: index % 3 === 2 ? 'whip' : 'cut',
      caption: beat.narration.split(/\s+/).slice(0, 6).join(' ').slice(0, 60),
      camera: { x: 540, y: 960, zoom: 1, drift: index % 2 === 0 ? 12 : -12 },
      characters: [{
        characterId: 'learner', x: 480, y: 1560, scale: 620,
        pose: STICK_POSES.includes(STICK_POSES[index % STICK_POSES.length]) ? STICK_POSES[index % STICK_POSES.length] : 'idle',
        expression: STICK_FIGURE_EXPRESSIONS.includes('happy') ? 'happy' : 'neutral',
        facing: index % 5 === 4 ? -1 : 1, speaking: true,
      }],
      props: [], effects: index === sceneCount - 1 ? ['sparkle'] : [],
    };
  });
  const plan = validateStickFigureScenePlan({
    version: 1,
    title: script.title,
    aspectRatio: '9:16', fps: 30,
    characters: [{ id: 'learner', name: 'Learner', color: '#e0392f', hat: 'none' }],
    scenes: rawScenes,
  }, request, script);

  // Re-time to the measured narration, exactly like the production worker.
  const scale = narrationSeconds / plan.durationSeconds;
  let aligned = 0;
  const alignedScenes = plan.scenes.map((scene) => {
    const start = aligned;
    const duration = (scene.end - scene.start) * scale;
    aligned += duration;
    return { ...scene, start: Number(start.toFixed(3)), end: Number(aligned.toFixed(3)) };
  });
  const words = [];
  alignedScenes.forEach((scene, index) => {
    const d = scene.end - scene.start;
    const tokens = scene.narration.match(/[\p{L}\p{N}’'-]+[.,!?]?/gu) || [];
    const weights = tokens.map((w) => Math.max(1, w.replace(/[^\p{L}\p{N}]/gu, '').length));
    const sum = weights.reduce((a, b) => a + b, 0) || 1;
    let at = scene.start;
    tokens.forEach((w, i) => {
      const span = d * weights[i] / sum;
      words.push({ w, s: Number(at.toFixed(3)), e: Number((at + span).toFixed(3)), line: index });
      at += span;
    });
  });
  const scenePlan = { ...plan, durationSeconds: narrationSeconds, scenes: alignedScenes, wordTimings: words };

  // Web render via the original Canvas engine.
  const segmentDir = path.join(workDir, segment.id);
  const webDir = path.join(segmentDir, 'web');
  await cp(UPSTREAM_STICK, webDir, { recursive: true });
  await cp(UPSTREAM_STICK_FONTS, path.join(webDir, 'fonts'), { recursive: true });
  await writeFile(path.join(webDir, 'scene-plan.js'), 'window.SBA_SCENE_PLAN=' + JSON.stringify(scenePlan) + ';\n');
  await writeFile(path.join(webDir, 'words.js'), 'const WORDS=' + JSON.stringify(words) + ';\n');
  await writeFile(path.join(webDir, 'warp.js'), 'window.WARP=null;\n');
  const silent = path.join(segmentDir, 'silent.mp4');
  // The upstream render tool navigates to <cwd>/web/index.html, so it must
  // run from the PARENT of the web directory.
  await run(process.execPath, [UPSTREAM_STICK_TOOLS, 'video', silent], segmentDir, {
    ...process.env, NODE_PATH: KIT_MODULES,
  });

  // Mux narration.
  const output = path.join(segmentDir, 'segment.mp4');
  await run('ffmpeg', [
    '-y', '-v', 'error', '-i', silent, '-i', narrationFile,
    '-map', '0:v:0', '-map', '1:a:0',
    '-vf', 'scale=1080:1920:flags=lanczos',
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '19', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-t', String(narrationSeconds + 0.2),
    '-movflags', '+faststart', output,
  ], segmentDir, process.env, 300000);
  await rm(webDir, { recursive: true, force: true }).catch(() => {});
  return { path: output, seconds: narrationSeconds, engine: 'stick-figure' };
}

// ---------------------------------------------------------------------------
// zach-3d adapter: deterministic plan from the validated fixture template,
// re-timed to the measured narration, rendered by the original Three.js
// engine, narration muxed on top.
export async function renderZach3dSegment({ segment, narrationFile, narrationSeconds, workDir }) {
  const { validateZachScenePlan } = await import('../zach-3d/scene-contract.mjs');
  const { alignZachPlanToAudio } = await import('../zach-3d/audio-sync.mjs');

  const fixture = JSON.parse(await readFile(ZACH_FIXTURE, 'utf8'));
  const sentences = String(segment.narration).split(/(?<=[.!?])\s+/).map((s) => s.trim()).filter(Boolean);
  const halves = [
    sentences.slice(0, Math.ceil(sentences.length / 2)).join(' ') || segment.narration,
    sentences.slice(Math.ceil(sentences.length / 2)).join(' ') || segment.narration,
  ];
  const plan = JSON.parse(JSON.stringify(fixture));
  plan.title = segment.title.slice(0, 80);
  plan.durationSeconds = Number(narrationSeconds.toFixed(3));
  plan.scenes = plan.scenes.map((scene, index) => ({
    ...scene,
    narration: halves[index % halves.length],
    captions: undefined,
  }));
  const alignedPlan = validateZachScenePlan(alignZachPlanToAudio(plan, narrationSeconds, [narrationSeconds / 2, narrationSeconds / 2]));

  const segmentDir = path.join(workDir, segment.id);
  const projectDir = path.join(segmentDir, 'engine');
  await cp(UPSTREAM_ZACH, projectDir, { recursive: true });
  await rm(path.join(projectDir, 'node_modules'), { recursive: true, force: true });
  await symlink(KIT_MODULES, path.join(projectDir, 'node_modules'), process.platform === 'win32' ? 'junction' : 'dir');
  await writeFile(path.join(projectDir, 'generated-plan.json'), JSON.stringify(alignedPlan));
  const silent = path.join(projectDir, 'silent.mp4');
  await run(process.execPath, ['render.mjs', 'video', 'silent.mp4', '30'], projectDir, {
    ...process.env, GL: process.env.GL || 'swiftshader', ANIM_BROWSER: 'bundled',
  });

  const output = path.join(segmentDir, 'segment.mp4');
  await run('ffmpeg', [
    '-y', '-v', 'error', '-i', silent, '-i', narrationFile,
    '-map', '0:v:0', '-map', '1:a:0',
    '-vf', 'scale=1080:1920:flags=lanczos',
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '19', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-t', String(narrationSeconds + 0.2),
    '-movflags', '+faststart', output,
  ], projectDir, process.env, 300000);
  await rm(projectDir, { recursive: true, force: true }).catch(() => {});
  return { path: output, seconds: narrationSeconds, engine: 'zach-3d' };
}

// ---------------------------------------------------------------------------
// Registry: engine id -> adapter.
export const MIXED_ENGINE_ADAPTERS = Object.freeze({
  'motion-graphics': { id: 'motion-graphics-scene', render: renderMotionGraphicsSegment, label: 'Motion Graphics' },
  'story-motion': { id: 'story-motion-scene', render: renderStoryMotionSegment, label: 'Story Motion 2D' },
  'stick-figure': { id: 'stick-figure-shot', render: renderStickFigureSegment, label: 'Stick Figure 2D' },
  'zach-3d': { id: 'zach-3d-scene', render: renderZach3dSegment, label: 'Zach-style 3D' },
});

export function adapterForEngine(engineId) {
  return MIXED_ENGINE_ADAPTERS[engineId] || null;
}
