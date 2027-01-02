import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  buildMixedVisualPlan,
  autoPlanSegmentsFromScript,
  autoPlanMixedVisualVideo,
  MIXED_VISUAL_ENGINES,
} from '../lib/mixed-visual-studio/orchestrator.mjs';
import {
  MIXED_ENGINE_ADAPTERS,
  adapterForEngine,
  renderMotionGraphicsSegment,
  renderStoryMotionSegment,
} from '../lib/mixed-visual-studio/adapters.mjs';
import { validateRenderedVideo } from '../lib/video-validation.mjs';

const execFileAsync = promisify(execFile);
const read = (file) => readFile(file, 'utf8');

const segment = (id, engine, extra = {}) => ({
  id, title: id, narration: `Explain ${id}`, durationSeconds: 8, engine, ...extra,
});

test('Mixed Visual Studio accepts a multi-engine sequence and preserves its order', () => {
  const plan = buildMixedVisualPlan({
    topic: 'How the human heart works',
    segments: [
      segment('intro', 'stick-figure'),
      segment('mechanism', 'zach-3d', { templateId: 'breakdown' }),
      segment('summary', 'story-motion', { templateId: 'minimalistic-graphics' }),
    ],
  });
  assert.equal(plan.status, 'planned');
  assert.deepEqual(plan.segments.map((item) => item.id), ['intro', 'mechanism', 'summary']);
  assert.deepEqual([...new Set(plan.segments.map((item) => item.engine))], ['stick-figure', 'zach-3d', 'story-motion']);
  assert.equal(plan.totalDurationSeconds, 24);
});

test('Mixed Visual Studio rejects a single-engine sequence because it is not mixed', () => {
  assert.throws(() => buildMixedVisualPlan({
    topic: 'A topic',
    segments: [segment('one', 'story-motion'), segment('two', 'story-motion')],
  }), /at least two different engines/i);
});

test('template assignment must match the selected engine', () => {
  assert.throws(() => buildMixedVisualPlan({
    topic: 'A topic',
    segments: [segment('one', 'story-motion', { templateId: 'minecraft' }), segment('two', 'zach-3d')],
  }), /not compatible/i);
});

test('unknown engines, templates, missing narration and invalid durations are rejected', () => {
  const base = [segment('one', 'story-motion'), segment('two', 'zach-3d')];
  assert.throws(() => buildMixedVisualPlan({ topic: 'Topic', segments: [segment('one', 'whiteboard'), segment('two', 'zach-3d')] }), /unsupported engine/i);
  assert.throws(() => buildMixedVisualPlan({ topic: 'Topic', segments: [segment('one', 'story-motion', { templateId: 'unknown' }), segment('two', 'zach-3d')] }), /unknown template/i);
  assert.throws(() => buildMixedVisualPlan({ topic: 'Topic', segments: [segment('one', 'story-motion', { narration: ' ' }), base[1]] }), /narration/i);
  assert.throws(() => buildMixedVisualPlan({ topic: 'Topic', segments: [segment('one', 'story-motion', { durationSeconds: 0 }), base[1]] }), /duration/i);
});

test('the plan is now production-ready: every engine adapter is connected and renderable', () => {
  const plan = buildMixedVisualPlan({
    topic: 'A topic',
    segments: [segment('one', 'stick-figure'), segment('two', 'zach-3d')],
  });
  assert.equal(plan.productionReady, true, 'production adapters are connected');
  assert.equal(plan.renderable, true, 'the worker renders this plan into a real MP4');
  assert.ok(plan.segments.every((item) => item.engineStatus === 'production'));
  assert.ok(plan.segments.every((item) => item.status === 'planned'));
  assert.ok(plan.segments.every((item) => adapterForEngine(item.engine)), 'every engine has an adapter');
  assert.ok(plan.segments.every((item) => item.engine !== 'whiteboard'));
  assert.equal(MIXED_VISUAL_ENGINES.whiteboard, undefined);
  // The motion graphics engine the studio advertises is available.
  assert.ok(MIXED_VISUAL_ENGINES['motion-graphics']);
  assert.ok(MIXED_ENGINE_ADAPTERS['motion-graphics']);
});

test('auto-planning splits a script into a multi-engine sequence without manual scenes', async () => {
  const plan = await autoPlanMixedVisualVideo({ topic: 'Best way to study as a JAMB student', targetDurationSeconds: 40 });
  assert.ok(plan.segments.length >= 4);
  assert.ok(new Set(plan.segments.map((s) => s.engine)).size >= 2, 'auto plans are mixed by construction');
  assert.equal(typeof plan.script, 'string');
  assert.equal(typeof plan.usedAI, 'boolean'); // false locally: deterministic fallback
  for (const seg of plan.segments) {
    assert.ok(seg.narration.length > 10);
    assert.ok(seg.durationSeconds > 1);
    assert.ok(MIXED_ENGINE_ADAPTERS[seg.engine], `engine ${seg.engine} has an adapter`);
  }
  assert.throws(() => autoPlanSegmentsFromScript({ topic: 'x', script: 'One sentence only.' }), /at least four sentences/i);
});

test('Mixed Visual Studio is independently routed in the admin sidebar', async () => {
  const { existsSync, readFileSync } = await import('node:fs');
  assert.equal(existsSync(new URL('../app/admin/mixed-visual-studio/page.js', import.meta.url)), true);
  assert.match(readFileSync(new URL('../components/AdminSidebar.js', import.meta.url), 'utf8'), /\/admin\/mixed-visual-studio/);
});

test('the worker is wired to the queue with the shared output validation gate', async () => {
  const worker = await read('local-video-renderer/mixed-visual-worker.js');
  assert.match(worker, /claim_mixed_visual_job/);
  assert.match(worker, /mixed_visual_job_heartbeat/);
  assert.match(worker, /mixed_visual_workers/);
  assert.match(worker, /adapterForEngine/);
  assert.match(worker, /synthesizeLine/);
  assert.match(worker, /validateRenderedVideo/);
  assert.match(worker, /uploadFinalVideo/);
  assert.match(worker, /content_assets/);
  assert.match(worker, /renderMusicBed/);
  const migration = await read('supabase/migrations/20270101090000_mixed_visual_studio.sql');
  assert.match(migration, /create table if not exists public\.mixed_visual_projects/);
  assert.match(migration, /create table if not exists public\.mixed_visual_jobs/);
  assert.match(migration, /for update skip locked/);
  assert.match(migration, /mixed-visual-render/);
  const route = await read('app/api/admin/mixed-visual-studio/route.js');
  assert.match(route, /requireAdminApi/);
  assert.match(route, /job_type: 'plan'/);
  assert.match(route, /Generate the segment plan before rendering/);
  const workflow = await read('.github/workflows/mixed-visual-worker.yml');
  assert.match(workflow, /mixed-visual-render/);
  assert.match(workflow, /node --test tests\/mixed-visual-studio\.test\.mjs/);
  assert.match(workflow, /kit\/setup\.sh/);
});

// ---------------------------------------------------------------------------
// REAL RENDER: two different engines through their actual production
// adapters (Remotion compositions), stitched and validated with the shared
// gate — the exact shape the worker assembles.
test('mixed adapters render real segments and combine into a validated MP4', { timeout: 420_000 }, async (t) => {
  const workDir = await mkdtemp(path.join(tmpdir(), 'sba-mixed-render-test-'));
  t.after(() => rm(workDir, { recursive: true, force: true }).catch(() => {}));

  const segments = [
    {
      id: 'opening', title: 'Study smart', engine: 'motion-graphics', engineLabel: 'Motion Graphics',
      narration: 'Most students think studying longer means learning more. The top students study in short focused bursts and test themselves early.',
    },
    {
      id: 'explanation', title: 'Why it works', engine: 'story-motion', engineLabel: 'Story Motion 2D',
      narration: 'Retrieval practice beats rereading because every recall strengthens the memory. Review your misses after one day, then three, then a week.',
    },
  ];

  // Narration stand-in: real audio files (the worker uses TTS here).
  const narrationFiles = [];
  const seconds = [4.0, 4.4];
  for (let index = 0; index < segments.length; index++) {
    const wav = path.join(workDir, `narration-${index}.wav`);
    await execFileAsync('ffmpeg', [
      '-y', '-v', 'error', '-f', 'lavfi', '-i', `sine=frequency=${330 + index * 110}:duration=${seconds[index]}`,
      '-c:a', 'pcm_s16le', '-ar', '48000', '-ac', '2', wav,
    ], { timeout: 120000 });
    narrationFiles.push(wav);
  }

  const rendered = [];
  for (let index = 0; index < segments.length; index++) {
    const adapter = adapterForEngine(segments[index].engine);
    const output = await adapter.render({
      segment: segments[index],
      narrationFile: narrationFiles[index],
      narrationSeconds: seconds[index],
      workDir,
    });
    assert.ok(output.path.endsWith('.mp4'));
    rendered.push(output);
  }
  assert.equal(new Set(rendered.map((r) => r.engine)).size, 2, 'two different engines rendered');

  // Assemble exactly like the worker: concat, narration track, music, mux.
  const { concatClips, concatAudio, mixAudio, muxFinal } = await import('../lib/template-studio/topic-video.mjs');
  const { buildMusicPlan } = await import('../lib/motion/direction-engine.js');
  const { renderMusicBed } = await import('../lib/motion/audio/music.js');
  const totalSeconds = Number(seconds.reduce((a, b) => a + b, 0).toFixed(3));
  const storyboard = path.join(workDir, 'storyboard.mp4');
  await concatClips(rendered.map((r) => r.path), storyboard);
  const narrationTrack = path.join(workDir, 'narration.wav');
  await concatAudio(narrationFiles, narrationTrack);
  const musicPlan = buildMusicPlan({
    direction: { id: 'mixed-visual', musicKit: 'pulse' },
    scenes: seconds.map((d) => ({ durationSeconds: d })),
    seed: 2027, totalDuration: totalSeconds,
  });
  const music = renderMusicBed({ musicPlan, totalDuration: totalSeconds, narrationWindows: [], seed: 2027 });
  const { writeFile } = await import('node:fs/promises');
  const musicFile = path.join(workDir, 'music.wav');
  await writeFile(musicFile, music.wav);
  const mixed = path.join(workDir, 'mix.m4a');
  await mixAudio({ narration: narrationTrack, music: musicFile, output: mixed, totalSeconds });
  const final = path.join(workDir, 'final.mp4');
  await muxFinal({ video: storyboard, audio: mixed, output: final, totalSeconds });

  const report = await validateRenderedVideo(final, {
    width: 1080, height: 1920, fps: 30,
    expectedDurationSeconds: totalSeconds,
    durationToleranceSeconds: Math.max(1.5, totalSeconds * 0.08),
    requireAudio: true,
    maxBlackRunSeconds: 0.9,
    maxBlackFrameRatio: 0.06,
  });
  assert.equal(report.videoCodec, 'h264');
  assert.equal(report.audioCodec, 'aac');
  assert.equal(report.blackSeconds, 0, 'both engine segments must be visible');
  assert.ok(Math.abs(report.durationSeconds - totalSeconds) < 1.5);
});
