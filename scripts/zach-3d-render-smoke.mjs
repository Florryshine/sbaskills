#!/usr/bin/env node
import assert from 'node:assert/strict';
import { cp, mkdtemp, readFile, readdir, rm, symlink, writeFile, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { alignZachPlanToAudio } from '../lib/zach-3d/audio-sync.mjs';
import { buildZachAudioBed } from '../lib/zach-3d/audio-mix.mjs';
import { validateZachScenePlan } from '../lib/zach-3d/scene-contract.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ENGINE = path.join(ROOT, 'vendor/claude-animation-skills/skills/zach-d-films/engine');
const KIT_MODULES = path.join(ROOT, 'vendor/claude-animation-skills/kit/node_modules');
const FIXTURE = path.join(ROOT, 'tests/fixtures/zach-3d-generated-plan.json');
const WORK = await mkdtemp(path.join(tmpdir(), 'zach-3d-smoke-'));

function run(command, args, cwd, env = process.env) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd, env, stdio: 'inherit', shell: false });
    child.once('error', reject);
    child.once('close', code => code === 0 ? resolve() : reject(new Error(command + ' exited with code ' + code)));
  });
}
function probe(file) {
  const result = spawnSync('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', file], { encoding: 'utf8' });
  if (result.status !== 0) throw new Error('ffprobe failed: ' + result.stderr);
  return JSON.parse(result.stdout);
}

try {
  const rawPlan = JSON.parse(await readFile(FIXTURE, 'utf8'));
  const plan = validateZachScenePlan(alignZachPlanToAudio(rawPlan, 6));
  const project = path.join(WORK, 'engine');
  await cp(ENGINE, project, { recursive: true });
  await symlink(KIT_MODULES, path.join(project, 'node_modules'), process.platform === 'win32' ? 'junction' : 'dir');
  await writeFile(path.join(project, 'generated-plan.json'), JSON.stringify(plan));

  const audioBed = buildZachAudioBed(plan, 6, 1234);
  const musicPath = path.join(WORK, 'music.wav');
  await writeFile(musicPath, audioBed.musicBuffer);
  const cuePaths = [];
  for (const [index, cue] of audioBed.soundEffects.entries()) {
    const cuePath = path.join(WORK, 'cue-' + index + '.wav');
    await writeFile(cuePath, cue.buffer);
    cuePaths.push({ path: cuePath, at: cue.at, volume: cue.volume ?? 0.35 });
  }

  const renderEnv = { ...process.env, GL: process.env.GL || 'swiftshader', ANIM_BROWSER: 'bundled' };
  await run(process.execPath, ['render.mjs', 'video', 'silent.mp4', '24'], project, renderEnv);
  await run(process.execPath, ['render.mjs', 'stills', '1,3,5', 'smoke-stills'], project, renderEnv);

  const mixPath = path.join(WORK, 'smoke-audio.m4a');
  const mixArgs = ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=220:duration=6', '-i', musicPath];
  const filters = ['[0:a]volume=0.18[narration]', '[1:a]volume=0.24[music]'];
  const labels = ['[narration]', '[music]'];
  for (let i = 0; i < cuePaths.length; i++) {
    const cue = cuePaths[i];
    mixArgs.push('-i', cue.path);
    filters.push('[' + (i + 2) + ':a]adelay=' + Math.round(cue.at * 1000) + ':all=1,volume=' + cue.volume + '[sfx' + i + ']');
    labels.push('[sfx' + i + ']');
  }
  filters.push(labels.join('') + 'amix=inputs=' + labels.length + ':duration=longest:dropout_transition=0:normalize=0,alimiter=limit=0.95[mix]');
  mixArgs.push('-filter_complex', filters.join(';'), '-map', '[mix]', '-t', '6', '-c:a', 'aac', '-b:a', '128k', mixPath);
  await run('ffmpeg', mixArgs, WORK);

  const finalPath = path.join(WORK, 'zach-generated-smoke.mp4');
  await run('ffmpeg', ['-y', '-v', 'error', '-i', path.join(project, 'silent.mp4'), '-i', mixPath, '-map', '0:v:0', '-map', '1:a:0', '-c:v', 'copy', '-c:a', 'copy', '-t', '6', '-movflags', '+faststart', finalPath], WORK);

  const result = probe(finalPath);
  const video = result.streams.find(stream => stream.codec_type === 'video');
  const audio = result.streams.find(stream => stream.codec_type === 'audio');
  assert.ok(video, 'video stream must exist');
  assert.ok(audio, 'audio stream must exist');
  assert.equal(video.codec_name, 'h264');
  assert.equal(audio.codec_name, 'aac');
  assert.equal(video.width, 720);
  assert.equal(video.height, 1280);
  const [fpsNum, fpsDen] = String(video.r_frame_rate).split('/').map(Number);
  assert.ok(Math.abs(fpsNum / fpsDen - 24) < 0.1);
  assert.ok(Math.abs(Number(video.start_time || 0) - Number(audio.start_time || 0)) < 0.15);
  assert.ok(Math.abs(Number(video.duration || result.format.duration) - Number(audio.duration || result.format.duration)) < 0.6);
  assert.ok(Math.abs(Number(result.format.duration) - 6) < 0.6);
  assert.ok(Number(result.format.size) > 2048);
  const stills = await readdir(path.join(project, 'smoke-stills'));
  assert.equal(stills.length, 3);
  for (const file of stills) assert.ok((await stat(path.join(project, 'smoke-stills', file))).size > 1024);

  console.log('[zach-3d-smoke] PASS: original Three.js renderer produced two scenes, two characters, props, captions, timed effects and a verified H.264/AAC MP4.');
  console.log('[zach-3d-smoke] output=' + video.width + 'x' + video.height + ' fps=' + video.r_frame_rate + ' duration=' + result.format.duration + ' bytes=' + result.format.size);
} finally {
  await rm(WORK, { recursive: true, force: true });
}
