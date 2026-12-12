#!/usr/bin/env node
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
import assert from 'node:assert/strict';
import { createClient } from '@supabase/supabase-js';
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { validateZachGenerationRequest } from '../lib/zach-3d/scene-contract.mjs';
import { validateZachScript } from '../lib/zach-3d/pipeline.mjs';
import { validateZachScenePlan } from '../lib/zach-3d/scene-contract.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ARTIFACTS = path.join(ROOT, 'artifacts', 'zach-3d-acceptance');
const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!SUPABASE_URL || !SERVICE_KEY) throw new Error('Acceptance test requires Supabase URL and service role key.');
const supabase = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { autoRefreshToken: false, persistSession: false } });
const request = validateZachGenerationRequest({
  topic: 'What would happen if a human suddenly became ten times stronger?',
  inputMode: 'question',
  durationSeconds: 60,
  aspectRatio: '9:16',
  resolution: '720p',
  fps: 24,
  speechRateWpm: 150,
  audience: 'general audience',
  voiceId: 'host_b',
  visualStyle: 'cinematic',
});

function run(command, args, cwd = ROOT) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd, env: { ...process.env, ZACH_3D_RUN_ONCE: '1' }, stdio: 'inherit', shell: false });
    child.once('error', reject);
    child.once('close', code => code === 0 ? resolve() : reject(new Error(command + ' exited with code ' + code)));
  });
}
function probe(file) {
  const result = spawnSync('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', file], { encoding: 'utf8' });
  if (result.status !== 0) throw new Error('ffprobe failed: ' + result.stderr);
  return JSON.parse(result.stdout);
}
async function loadJob(id) {
  const { data, error } = await supabase.from('upstream_template_jobs').select('*').eq('id', id).eq('template_id', 'zach-d-films').single();
  if (error) throw new Error('Could not read acceptance job: ' + error.message);
  return data;
}
async function waitFor(id, statuses, timeoutMs) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const job = await loadJob(id);
    if (statuses.includes(job.status)) return job;
    await new Promise(resolve => setTimeout(resolve, 5000));
  }
  throw new Error('Timed out waiting for job ' + id + ' to reach: ' + statuses.join(', '));
}
async function runUntilReviewOrFailure(id) {
  for (let attempt = 0; attempt < 5; attempt++) {
    await run(process.execPath, ['local-video-renderer/zach-3d-worker.js']);
    const job = await loadJob(id);
    if (job.status === 'awaiting_review' || job.status === 'failed') return job;
  }
  return waitFor(id, ['awaiting_review', 'failed'], 60000);
}
async function runUntilCompleteOrFailure(id) {
  for (let attempt = 0; attempt < 5; attempt++) {
    await run(process.execPath, ['local-video-renderer/zach-3d-worker.js']);
    const job = await loadJob(id);
    if (job.status === 'completed' || job.status === 'failed') return job;
  }
  return waitFor(id, ['completed', 'failed'], 1800000);
}

await rm(ARTIFACTS, { recursive: true, force: true });
await mkdir(ARTIFACTS, { recursive: true });
const { data: created, error: createError } = await supabase.from('upstream_template_jobs').insert({
  template_id: 'zach-d-films',
  title: 'Acceptance — ten times stronger human',
  spec: request,
  topic: request.topic,
  request,
  status: 'queued',
  stage: 'queued',
  progress: 0,
  stage_message: 'Automated end-to-end acceptance test.',
}).select('id').single();
if (createError) throw new Error('Could not create acceptance job: ' + createError.message);
const jobId = created.id;
console.log('[zach-3d-acceptance] created ' + jobId);

try {
  const reviewJob = await runUntilReviewOrFailure(jobId);
  if (reviewJob.status === 'failed') throw new Error('Script/scene preparation failed: ' + reviewJob.error_message);
  const script = validateZachScript(reviewJob.script, request.durationSeconds, request.speechRateWpm);
  const scenePlan = validateZachScenePlan(reviewJob.scene_plan);
  assert.ok(scenePlan.characters.length >= 2, 'acceptance scene plan must contain at least two characters');
  assert.ok(scenePlan.scenes.length >= 2, 'acceptance scene plan must contain multiple scenes');
  assert.ok(new Set(scenePlan.scenes.flatMap(scene => scene.props)).size >= 2, 'acceptance scene plan must use multiple props');
  assert.ok(scenePlan.scenes.some(scene => scene.actions.length > 0), 'acceptance scene plan must animate characters');
  assert.ok(scenePlan.scenes.some(scene => scene.captions.length > 0), 'acceptance scene plan must include captions');

  const { data: approved, error: approveError } = await supabase.from('upstream_template_jobs').update({
    script,
    scene_plan: scenePlan,
    status: 'queued',
    stage: 'queued',
    progress: 20,
    stage_message: 'Acceptance harness approved the generated script and scene plan.',
    approved_at: new Date().toISOString(),
    error_message: null,
    cancel_requested: false,
    updated_at: new Date().toISOString(),
  }).eq('id', jobId).eq('template_id', 'zach-d-films').eq('status', 'awaiting_review').select('id').maybeSingle();
  if (approveError || !approved) throw new Error('Could not approve acceptance script/scene plan: ' + (approveError?.message || 'review state changed'));

  const completed = await runUntilCompleteOrFailure(jobId);
  if (completed.status !== 'completed') throw new Error('Production render failed: ' + completed.error_message);
  assert.ok(completed.video_url, 'completed job must contain a public MP4 URL');

  const head = await fetch(completed.video_url, { method: 'HEAD' });
  if (!head.ok) throw new Error('Uploaded MP4 is not reachable: HTTP ' + head.status);
  const download = await fetch(completed.video_url);
  if (!download.ok) throw new Error('Could not download uploaded MP4: HTTP ' + download.status);
  const mp4 = Buffer.from(await download.arrayBuffer());
  const mp4Path = path.join(ARTIFACTS, 'ten-times-stronger.mp4');
  await writeFile(mp4Path, mp4);
  const metadata = probe(mp4Path);
  const video = metadata.streams.find(stream => stream.codec_type === 'video');
  const audio = metadata.streams.find(stream => stream.codec_type === 'audio');
  assert.ok(video && audio, 'final MP4 must contain video and audio');
  assert.equal(video.codec_name, 'h264');
  assert.equal(audio.codec_name, 'aac');
  assert.equal(video.width, 720);
  assert.equal(video.height, 1280);
  const [fpsNumerator, fpsDenominator] = String(video.r_frame_rate).split('/').map(Number);
  assert.ok(Math.abs(fpsNumerator / fpsDenominator - request.fps) < 0.1);
  assert.ok(Math.abs(Number(video.start_time || 0) - Number(audio.start_time || 0)) < 0.15);
  assert.ok(Math.abs(Number(video.duration || metadata.format.duration) - Number(audio.duration || metadata.format.duration)) < 0.6);
  assert.ok(Number(metadata.format.size) > 2048);

  const duration = Number(metadata.format.duration);
  const frameTimes = [Math.min(1, duration / 4), duration / 2, Math.max(0.2, duration - 1)];
  for (let index = 0; index < frameTimes.length; index++) {
    const framePath = path.join(ARTIFACTS, 'frame-' + (index + 1) + '.png');
    await run('ffmpeg', ['-y', '-v', 'error', '-ss', String(frameTimes[index]), '-i', mp4Path, '-frames:v', '1', framePath]);
    assert.ok((await stat(framePath)).size > 2048, 'rendered frame ' + (index + 1) + ' must not be empty');
  }
  const manifest = {
    jobId,
    topic: request.topic,
    script,
    sceneCount: scenePlan.scenes.length,
    characters: scenePlan.characters.map(character => ({ id: character.id, voiceId: character.voiceId || request.voiceId })),
    props: [...new Set(scenePlan.scenes.flatMap(scene => scene.props))],
    assetSubstitutions: completed.asset_substitutions || [],
    videoUrl: completed.video_url,
    storageProvider: completed.storage_provider,
    durationSeconds: metadata.format.duration,
    bytes: metadata.format.size,
    width: video.width,
    height: video.height,
    fps: video.r_frame_rate,
    videoCodec: video.codec_name,
    audioCodec: audio.codec_name,
  };
  await writeFile(path.join(ARTIFACTS, 'manifest.json'), JSON.stringify(manifest, null, 2));
  console.log('[zach-3d-acceptance] PASS', JSON.stringify({ jobId, duration: metadata.format.duration, dimensions: video.width + 'x' + video.height, fps: video.r_frame_rate, bytes: metadata.format.size, videoUrl: completed.video_url }));
} catch (error) {
  await writeFile(path.join(ARTIFACTS, 'failure.txt'), String(error.stack || error));
  throw error;
}
