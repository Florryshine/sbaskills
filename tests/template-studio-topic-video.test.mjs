// Template Studio topic-to-video tests: planner (all 13 templates produce
// valid, renderable specs), migration fixes, worker wiring, and a REAL
// assembly test that drives the actual concat/mix/validate pipeline with real
// ffmpeg (stub clips + real narration tones stand in for the upstream
// HyperFrames render, which CI covers separately with the full smoke suite).

import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { planTemplateVideoWithScript, CLIP_SECONDS } from '../lib/template-studio/topic-planner.mjs';
import { assembleTopicVideo } from '../lib/template-studio/topic-video.mjs';
import { validateUpstreamTemplateSpec } from '../lib/template-studio/spec-contract.mjs';
import { TEMPLATE_CATALOG } from '../lib/template-studio/catalog.mjs';
import { validateRenderedVideo } from '../lib/video-validation.mjs';

const execFileAsync = promisify(execFile);
const read = (file) => readFile(file, 'utf8');

const ALL_TEMPLATE_IDS = TEMPLATE_CATALOG.map((t) => t.id);

test('every template in the catalog has a scene spec writer and a clip length', () => {
  for (const id of ALL_TEMPLATE_IDS) {
    assert.ok(CLIP_SECONDS[id], `${id}: clip length missing`);
  }
});

test('the DB constraint now allows all 13 templates (5 previously failed with a 500)', async () => {
  const migration = await read('supabase/migrations/20270101080000_template_studio_topic_video.sql');
  for (const id of ALL_TEMPLATE_IDS) {
    assert.match(migration, new RegExp(`'${id}'`), `${id} must be allowed by the check constraint`);
  }
  assert.match(migration, /drop constraint if exists template_render_jobs_template_id_check/);
  assert.match(migration, /add column if not exists mode text/);
});

test('the topic planner storyboards every template with valid, renderable specs', async () => {
  const topic = 'How to study effectively for JAMB 2027';
  const script = 'Discipline beats motivation. The top ten percent study in short focused bursts of 25 minutes. '
    + 'They test themselves instead of rereading notes. Review your misses after one day, then three, then a week. '
    + 'Sleep files the lesson into memory. Teach it to someone else. Start today.';
  for (const templateId of ALL_TEMPLATE_IDS) {
    const plan = await planTemplateVideoWithScript({ topic, templateId, targetDurationSeconds: 30, script });
    assert.ok(plan.scenes.length >= 4, `${templateId}: expected a real storyboard, got ${plan.scenes.length}`);
    assert.ok(plan.plannedTotalSeconds >= 12, `${templateId}: storyboard too short`);
    for (const scene of plan.scenes) {
      assert.ok(scene.heading && scene.narration, `${templateId}/${scene.id}: missing heading/narration`);
      // The same validator the queue worker uses — planned scenes must render.
      validateUpstreamTemplateSpec(templateId, scene.spec);
    }
    // Deterministic: same input -> same specs.
    const again = await planTemplateVideoWithScript({ topic, templateId, targetDurationSeconds: 30, script });
    assert.deepEqual(
      again.scenes.map((s) => s.spec),
      plan.scenes.map((s) => s.spec),
      `${templateId}: planning must be deterministic`,
    );
  }
});

test('the planner sizes the storyboard to the requested duration', async () => {
  const plan = await planTemplateVideoWithScript({
    topic: 'Photosynthesis', templateId: 'kurzgesagt', targetDurationSeconds: 60,
    script: null,
  });
  assert.ok(plan.scenes.length >= 10, `a 60s target needs ~15 clips, got ${plan.scenes.length}`);
  assert.equal(typeof plan.script, 'string');
  assert.equal(typeof plan.usedAI, 'boolean'); // false here: no LLM configured
});

test('the worker wires the topic pipeline end to end', async () => {
  const worker = await read('local-video-renderer/template-studio-worker.js');
  assert.match(worker, /mode === 'topic'/);
  assert.match(worker, /planTemplateVideoWithScript/);
  assert.match(worker, /assembleTopicVideo/);
  assert.match(worker, /synthesizeLine/);
  assert.match(worker, /renderMusicBed/);
  assert.match(worker, /validateRenderedVideo/);
  assert.match(worker, /buildUpstreamTemplate/);
  const route = await read('app/api/admin/template-studio/route.js');
  assert.match(route, /create-topic-video/);
  assert.match(route, /targetDurationSeconds/);
});

// ---------------------------------------------------------------------------
// REAL ASSEMBLY: stub clip renderer (real ffmpeg lavfi clips at the template's
// native 1080x1920) + real tone narration + real music buffer, driven through
// the exact assembleTopicVideo the worker uses, validated with the shared gate.
test('assembleTopicVideo produces a validated, narrated storyboard MP4', { timeout: 240_000 }, async (t) => {
  const workDir = await mkdtemp(path.join(tmpdir(), 'sba-template-assembly-'));
  t.after(() => rm(workDir, { recursive: true, force: true }).catch(() => {}));

  const scenes = [
    { id: 's1', heading: 'Discipline', narration: 'Discipline beats motivation.', estimatedSeconds: 3.5 },
    { id: 's2', heading: 'Focus', narration: 'Study in short focused bursts.', estimatedSeconds: 3.2 },
    { id: 's3', heading: 'Review', narration: 'Review your misses after one day.', estimatedSeconds: 3.6 },
  ];
  const sceneSeconds = [3.5, 3.2, 3.6];
  const totalSeconds = sceneSeconds.reduce((a, b) => a + b, 0);

  // Stub "upstream renderer": real 1080x1920 h264 clips with distinct colours.
  const clipRenderer = async (scene, index) => {
    const file = path.join(workDir, `upstream-${index}.mp4`);
    const hue = index === 0 ? 'testsrc2' : index === 1 ? 'smptebars' : 'gradients';
    await execFileAsync('ffmpeg', [
      '-y', '-v', 'error',
      '-f', 'lavfi', '-i', `${hue}=size=1080x1920:rate=30:duration=4.0`,
      '-c:v', 'libx264', '-pix_fmt', 'yuv420p', file,
    ], { timeout: 120000 });
    return { path: file };
  };

  // Real "narration": distinct tones sized to the scene timings.
  const narrationFiles = [];
  for (let index = 0; index < scenes.length; index++) {
    const wav = path.join(workDir, `narr-${index}.wav`);
    await execFileAsync('ffmpeg', [
      '-y', '-v', 'error',
      '-f', 'lavfi', '-i', `sine=frequency=${440 + index * 110}:duration=${sceneSeconds[index]}`,
      '-c:a', 'pcm_s16le', '-ar', '48000', '-ac', '2', wav,
    ], { timeout: 120000 });
    narrationFiles.push({ path: wav, seconds: sceneSeconds[index] });
  }

  const { renderMusicBed } = await import('../lib/motion/audio/music.js');
  const { buildMusicPlan } = await import('../lib/motion/direction-engine.js');
  const musicPlan = buildMusicPlan({
    direction: { id: 'template-studio', musicKit: 'pulse' },
    scenes: scenes.map((scene, index) => ({ durationSeconds: sceneSeconds[index] })),
    seed: 2027,
    totalDuration: totalSeconds,
  });
  const music = renderMusicBed({ musicPlan, totalDuration: totalSeconds, narrationWindows: [], seed: 2027 });

  let validated = null;
  const assembled = await assembleTopicVideo({
    scenes,
    clipRenderer,
    narrationFiles,
    musicBuffer: music.wav,
    orientation: '9:16',
    workDir,
    validate: async (final, ctx) => {
      validated = await validateRenderedVideo(final, {
        width: ctx.dims.width, height: ctx.dims.height, fps: 30,
        expectedDurationSeconds: ctx.totalSeconds,
        durationToleranceSeconds: 1.2,
        requireAudio: true,
        maxBlackRunSeconds: 0.9,
        maxBlackFrameRatio: 0.06,
      });
    },
  });
  assert.ok(validated, 'the validate callback must run');
  assert.equal(validated.videoCodec, 'h264');
  assert.equal(validated.audioCodec, 'aac');
  assert.equal(validated.width, 1080);
  assert.equal(validated.height, 1920);
  assert.ok(Math.abs(assembled.durationSeconds - totalSeconds) < 0.01);
  assert.ok(assembled.buffer.length > 100_000, 'the final MP4 is a real file');
  assert.equal(validated.blackSeconds, 0, 'the storyboard must be visible throughout');
});

test('unknown templates are rejected by the planner', async () => {
  await assert.rejects(
    () => planTemplateVideoWithScript({ topic: 'x', templateId: 'not-a-template', targetDurationSeconds: 30 }),
    /Unknown template/,
  );
});
