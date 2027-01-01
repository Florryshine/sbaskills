// Text Animation Video Engine tests: planner determinism + limits, queue
// contract, worker wiring, and a REAL Remotion render that must pass the
// shared output validation (dimensions, duration, codecs, black frames and a
// real audio stream from a static music bed).

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, rm, writeFile, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  planTextAnimationVideo,
  deriveScenesFromScript,
  TEXT_ANIMATION_MODES,
  TEXT_ANIMATION_PRESET_IDS,
} from '../lib/text-animations/planner.mjs';
import { renderMusicBed } from '../lib/motion/audio/music.js';
import { validateRenderedVideo } from '../lib/video-validation.mjs';

const read = (file) => readFile(file, 'utf8');

test('planner turns a topic into a full storyboard without any LLM (deterministic fallback)', async () => {
  const plan = await planTextAnimationVideo({
    inputMode: 'topic', text: 'How to study effectively for JAMB 2027', targetDurationSeconds: 30,
  });
  assert.ok(plan.objective.length > 10);
  assert.ok(plan.audience.length > 3);
  assert.ok(plan.script.length > 60);
  assert.ok(plan.scenes.length >= 4, `expected several scenes, got ${plan.scenes.length}`);
  assert.ok(plan.estimatedTotalSeconds >= 12);
  assert.equal(typeof plan.usedAI, 'boolean');
  for (const scene of plan.scenes) {
    assert.ok(scene.id && scene.narration && scene.text, 'every scene has id, narration and on-screen text');
    assert.ok(scene.text.split(/\s+/).length <= 9, `on-screen text stays short: "${scene.text}"`);
    assert.ok(scene.durationSeconds >= 2);
    assert.ok(TEXT_ANIMATION_MODES.includes(scene.animationMode));
  }
  // Determinism: same input, same plan.
  const again = await planTextAnimationVideo({
    inputMode: 'topic', text: 'How to study effectively for JAMB 2027', targetDurationSeconds: 30,
  });
  assert.equal(again.script, plan.script);
  assert.deepEqual(again.scenes.map((s) => s.text), plan.scenes.map((s) => s.text));
});

test('planner accepts a supplied script verbatim and never calls the LLM for it', async () => {
  const script = 'Discipline beats motivation. Show up on the boring days. That is where the results hide. Start now.';
  const plan = await planTextAnimationVideo({ inputMode: 'script', text: '', script, targetDurationSeconds: 20 });
  assert.equal(plan.script, script);
  assert.equal(plan.usedAI, false);
  assert.ok(plan.scenes.length >= 3);
});

test('scene derivation enforces the on-screen text budget and picks emphasis words', () => {
  const scenes = deriveScenesFromScript(
    'The top ten percent study in short focused bursts every single day of the week without ever rereading their notes.',
  );
  assert.equal(scenes.length, 1);
  assert.ok(scenes[0].text.split(/\s+/).length <= 9);
  assert.ok(scenes[0].text.endsWith('…'), 'long sentences are truncated with an ellipsis');
  assert.ok(scenes[0].emphasis && scenes[0].emphasis.length > 3, 'an emphasis word is picked');
});

test('message mode builds a motivational reel', async () => {
  const plan = await planTextAnimationVideo({
    inputMode: 'message', text: 'Discipline beats motivation', targetDurationSeconds: 20,
  });
  assert.ok(plan.script.includes('Discipline beats motivation'));
  assert.ok(plan.scenes.length >= 3);
});

test('invalid input modes and empty input are rejected', async () => {
  await assert.rejects(
    () => planTextAnimationVideo({ inputMode: 'vibe', text: 'x' }),
    /Input mode must be one of/,
  );
  await assert.rejects(
    () => planTextAnimationVideo({ inputMode: 'topic', text: '' }),
    /A topic, message or script is required/,
  );
});

test('the composition is registered once and the worker is wired to the queue', async () => {
  const root = await read('remotion/Root.jsx');
  assert.equal((root.match(/id="TextAnimationsVideo"/g) || []).length, 1);
  assert.match(root, /TextAnimationsVideo/);

  const worker = await read('local-video-renderer/text-animation-worker.js');
  assert.match(worker, /claim_text_animation_job/);
  assert.match(worker, /text_animation_job_heartbeat/);
  assert.match(worker, /text_animation_workers/);
  assert.match(worker, /planTextAnimationVideo/);
  assert.match(worker, /synthesizeLine/);
  assert.match(worker, /validateRenderedVideo/);
  assert.match(worker, /uploadFinalVideo/);
  assert.match(worker, /content_assets/);
  assert.match(worker, /media_files/);

  const migration = await read('supabase/migrations/20270101070000_text_animation_engine.sql');
  assert.match(migration, /create table if not exists public\.text_animation_projects/);
  assert.match(migration, /create table if not exists public\.text_animation_jobs/);
  assert.match(migration, /claim_text_animation_job/);
  assert.match(migration, /for update skip locked/);
  assert.match(migration, /heartbeat_at < now\(\) - interval '5 minutes'/);
  assert.match(migration, /text-animation-render/);

  const route = await read('app/api/admin/text-animations/route.js');
  assert.match(route, /requireAdminApi/);
  assert.match(route, /job_type: 'plan'/);
  assert.match(route, /Generate the storyboard before rendering/);

  const workflow = await read('.github/workflows/text-animation-worker.yml');
  assert.match(workflow, /text-animation-render/);
  assert.match(workflow, /node --test tests\/text-animations\.test\.mjs/);
});

// ---------------------------------------------------------------------------
// REAL RENDER: the actual production composition through the Remotion bundle,
// with a real music bed passed as a bundle asset and validated output.
test('TextAnimationsVideo renders a real, audible, correctly timed MP4', { timeout: 300_000 }, async (t) => {
  const outDir = await mkdtemp(path.join(tmpdir(), 'sba-text-anim-render-test-'));
  const publicDir = path.join(process.cwd(), 'public');
  const musicFile = path.join(publicDir, 'test-text-animation-music.wav');
  t.after(() => Promise.all([
    rm(outDir, { recursive: true, force: true }),
    rm(musicFile, { force: true }),
  ]).catch(() => {}));

  const plan = await planTextAnimationVideo({
    inputMode: 'message', text: 'Discipline beats motivation', targetDurationSeconds: 15,
  });
  const scenes = plan.scenes.map((scene) => ({ ...scene, durationSeconds: 2.0 }));
  const plannedSeconds = scenes.reduce((sum, scene) => sum + scene.durationSeconds, 0) + 0.5;

  const { buildMusicPlan } = await import('../lib/motion/direction-engine.js');
  const musicPlan = buildMusicPlan({
    direction: { id: 'text-animations', musicKit: 'pulse' },
    scenes: scenes.map((scene) => ({ durationSeconds: scene.durationSeconds })),
    seed: 2027,
    totalDuration: plannedSeconds,
  });
  const music = renderMusicBed({
    musicPlan,
    totalDuration: plannedSeconds,
    narrationWindows: [],
    seed: 2027,
  });
  await writeFile(musicFile, music.wav);

  const { bundle } = await import('@remotion/bundler');
  const { selectComposition, renderMedia } = await import('@remotion/renderer');
  const entryPoint = path.join(process.cwd(), 'remotion', 'index.js');
  const serveUrl = await bundle({ entryPoint, publicDir });
  const inputProps = {
    scenes,
    preset: 'impact',
    animation: 'auto',
    brand: 'SHINEY BRAIN ACADEMY',
    orientation: '9:16',
    subtitles: true,
    audio: {
      musicUrl: 'static:test-text-animation-music.wav',
      musicVolume: 0.6,
      narration: {},
      sfx: {},
      narrationVolume: 1,
    },
  };
  const composition = await selectComposition({
    serveUrl, id: 'TextAnimationsVideo', inputProps, timeoutInMilliseconds: 120000,
  });
  const outputLocation = path.join(outDir, 'text-animation.mp4');
  await renderMedia({
    composition: { ...composition, width: 1080, height: 1920 },
    serveUrl, codec: 'h264', outputLocation, inputProps, concurrency: 2,
  });

  const report = await validateRenderedVideo(outputLocation, {
    width: 1080, height: 1920, fps: 30,
    expectedDurationSeconds: composition.durationInFrames / composition.fps,
    durationToleranceSeconds: 1,
    requireAudio: true,
  });
  assert.equal(report.videoCodec, 'h264');
  assert.equal(report.audioCodec, 'aac');
  assert.equal(report.blackSeconds, 0, 'kinetic typography must be visible in every frame');
  assert.ok(Math.abs(report.durationSeconds - plannedSeconds) < 1, `rendered ${report.durationSeconds}s, planned ${plannedSeconds}s`);
});

test('preset and animation mode registries stay in sync with the composition', async () => {
  const composition = await read('remotion/text-animations/TextAnimationsVideo.jsx');
  for (const preset of TEXT_ANIMATION_PRESET_IDS) {
    assert.match(composition, new RegExp(`id: '${preset}'`));
  }
  for (const mode of TEXT_ANIMATION_MODES) {
    if (mode === 'auto') continue;
    assert.match(composition, new RegExp(`'${mode}'`), `mode ${mode} handled`);
  }
});
