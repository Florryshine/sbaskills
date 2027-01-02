// Motion Graphics production tests: pure planning rules + a REAL Remotion
// render that must pass the shared output validation (dimensions, duration,
// black frames, playable MP4). No Supabase required — the worker path is
// exercised through the same composition + validation it uses.

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { buildCreativeDirection } from '../lib/motion/direction-engine.js';
import {
  sceneBoundariesFromDurations, alignMusicPlan, sharedNarrationTrack,
  sceneNarrationForComposition, silentNarrationForScene, scriptWordBudget,
  sceneBudgetForTarget,
} from '../lib/motion/production.mjs';
import { renderMusicBed } from '../lib/motion/audio/music.js';
import { validateRenderedVideo } from '../lib/video-validation.mjs';

test('scene boundaries follow measured narration durations, not the plan', () => {
  const scenes = [
    { id: 'a', durationSeconds: 2.5 },
    { id: 'b', durationSeconds: 4.25 },
    { id: 'c', durationSeconds: 3 },
  ];
  assert.deepEqual(sceneBoundariesFromDurations(scenes), [0, 2.5, 6.75]);
  const plan = { style: 'pulse', tempo: 110, sceneBoundaries: [0, 9, 20], progression: [] };
  const aligned = alignMusicPlan(plan, scenes);
  assert.equal(aligned.style, 'pulse');
  assert.deepEqual(aligned.sceneBoundaries, [0, 2.5, 6.75], 'music impacts must land on re-measured cuts');
  assert.deepEqual(plan.sceneBoundaries, [0, 9, 20], 'the original plan object is not mutated');
  assert.equal(alignMusicPlan(null, scenes), null);
});

test('an uploaded full-track narration is exposed once as a shared track', () => {
  const narrationMap = {
    __shared__: { audioUrl: 'https://cdn.example/track.mp3', durationSeconds: 41.2 },
    s1: { sceneId: 's1', audioUrl: 'https://cdn.example/track.mp3', durationSeconds: 10, words: [] },
    s2: { sceneId: 's2', audioUrl: 'https://cdn.example/track.mp3', durationSeconds: 31.2, words: [] },
  };
  const shared = sharedNarrationTrack(narrationMap);
  assert.equal(shared.url, 'https://cdn.example/track.mp3');
  assert.equal(shared.volume, 1);
  const scenes = sceneNarrationForComposition(narrationMap);
  assert.deepEqual(Object.keys(scenes), ['s1', 's2']);
  assert.equal(sharedNarrationTrack({ s1: { audioUrl: 'x' } }), null);
});

test('silent narration entries carry timings and captions without TTS audio', () => {
  const scene = { id: 's1', narration: 'Silence is a feature when you choose it deliberately.' };
  const entry = silentNarrationForScene(scene);
  assert.equal(entry.silent, true);
  assert.equal(entry.audioUrl, null);
  assert.ok(entry.durationSeconds >= 2.2);
  assert.ok(entry.words.length > 0, 'caption word timings are still planned');
  assert.ok(entry.words.every((word) => word.end <= entry.durationSeconds + 0.01));
});

test('script and scene budgets scale with the requested runtime', () => {
  assert.equal(scriptWordBudget(60), 156);
  assert.equal(scriptWordBudget(600), 1560);
  assert.equal(scriptWordBudget(null), 78);
  assert.equal(sceneBudgetForTarget(30), 10);
  assert.equal(sceneBudgetForTarget(60), 10);
  assert.equal(sceneBudgetForTarget(180), 18);
  assert.equal(sceneBudgetForTarget(600), 60);
});

test('long scripts plan enough scenes to stay visually varied', () => {
  const longText = Array.from({ length: 60 }, (_, i) =>
    `Beat number ${i + 1} says the same thing with different words and one clear idea.`).join(' ');
  const spec = buildCreativeDirection({ scriptText: longText, maxScenes: sceneBudgetForTarget(300) });
  assert.ok(spec.scenes.length >= 25, `expected a varied scene plan, got ${spec.scenes.length}`);
  const total = spec.scenes.reduce((sum, scene) => sum + scene.durationSeconds, 0);
  // Estimates are word-count based; TTS re-times later. The plan must land in
  // the right ballpark and never collapse into a handful of long scenes.
  assert.ok(total > 120 && total < 400, `planned runtime ${total.toFixed(0)}s is out of range for a 300s target`);
  assert.ok(spec.scenes.every((scene) => scene.durationSeconds <= 16), 'no scene may exceed the estimator ceiling');
});

// ---------------------------------------------------------------------------
// REAL RENDER: silent-mode composition through the actual Remotion bundle,
// validated with the shared output gate (dimensions, duration, black frames).
test('MotionGraphicsVideo renders a real, visible, correctly timed MP4', { timeout: 300_000 }, async (t) => {
  const outDir = await mkdtemp(path.join(tmpdir(), 'sba-motion-render-test-'));
  t.after(() => rm(outDir, { recursive: true, force: true }).catch(() => {}));

  const scriptText = 'Most students think studying longer means learning more. '
    + 'That is wrong. The top ten percent study in short focused bursts. '
    + 'They use active recall instead of rereading. '
    + 'Research shows retrieval practice doubles retention. '
    + 'Space your reviews across days. Test yourself before you feel ready. '
    + 'Study smart, not long.';
  const spec = buildCreativeDirection({ scriptText, topic: 'How to study effectively', maxScenes: 8 });
  const scenes = spec.scenes.map((scene) => ({
    ...scene,
    durationSeconds: 2.2, // keep the render fast; the rules under test are shape rules
  }));
  const narration = Object.fromEntries(scenes.map((scene) => [scene.id, silentNarrationForScene(scene)]));
  const plannedSeconds = scenes.reduce((sum, scene) => sum + scene.durationSeconds, 0) + 0.5;

  const { bundle } = await import('@remotion/bundler');
  const { selectComposition, renderMedia } = await import('@remotion/renderer');
  const entryPoint = path.join(process.cwd(), 'remotion', 'index.js');
  const serveUrl = await bundle({ entryPoint });
  const inputProps = {
    spec: { direction: spec.direction, scenes, musicPlan: alignMusicPlan(spec.musicPlan, scenes), title: spec.title, seed: spec.seed },
    musicReactivity: null,
    audio: { musicUrl: null, musicVolume: 0.9, narration, sfx: {}, narrationVolume: 1 },
    orientation: '9:16',
    subtitles: true,
    brandLine: 'Shiney Brain Academy',
  };
  const composition = await selectComposition({
    serveUrl, id: 'MotionGraphicsVideo', inputProps, timeoutInMilliseconds: 120000,
  });
  const outputLocation = path.join(outDir, 'motion.mp4');
  await renderMedia({
    composition: { ...composition, width: 1080, height: 1920 },
    serveUrl, codec: 'h264', outputLocation, inputProps, concurrency: 2,
  });

  const report = await validateRenderedVideo(outputLocation, {
    width: 1080, height: 1920, fps: 30,
    expectedDurationSeconds: composition.durationInFrames / composition.fps,
    durationToleranceSeconds: 1,
    requireAudio: false, // silent mode renders visuals + captions only
    maxBlackRunSeconds: 0.9,
    maxBlackFrameRatio: 0.06,
  });
  assert.ok(report.durationSeconds >= plannedSeconds - 1.5);
  assert.ok(Math.abs(report.durationSeconds - plannedSeconds) < 1, `rendered ${report.durationSeconds}s, planned ${plannedSeconds}s`);
  assert.equal(report.videoCodec, 'h264');
  assert.equal(report.blackSeconds, 0, 'a healthy motion graphics render has no black runs');
});
