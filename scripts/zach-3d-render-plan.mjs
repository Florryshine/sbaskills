#!/usr/bin/env node
// Render an approved Zach 3D scene-plan fixture into a finished MP4 without
// Supabase or R2: narration TTS (with an offline silence fallback), audio
// alignment, procedural music + SFX bed, browser engine render, mix, mux and
// verification. This is the same PASS-2 production path the queue worker runs,
// packaged for local development, CI smoke renders and engine test videos.
//
//   node scripts/zach-3d-render-plan.mjs <plan.json> [--out DIR] [--label NAME]
//        [--no-tts] [--fast] [--fps 30] [--frames-per-second 0.25]
//
// --no-tts synthesizes a calm silence bed sized from the narration estimate so
// the render pipeline still runs fully offline.
import { cp, mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { alignZachPlanToAudio } from '../lib/zach-3d/audio-sync.mjs';
import { buildZachAudioBed } from '../lib/zach-3d/audio-mix.mjs';
import { estimateNarrationDuration, normalizeZachScenePlanOutput, validateZachScenePlan } from '../lib/zach-3d/scene-contract.mjs';
import { synthesizeLine, getAudioExtension } from '../lib/podcastTTS.js';
import { getZachSceneAudioFilenames } from '../lib/zach-3d/audio-paths.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ENGINE = path.join(ROOT, 'vendor/claude-animation-skills/skills/zach-d-films/engine');
const KIT_MODULES = path.join(ROOT, 'vendor/claude-animation-skills/kit/node_modules');

const args = process.argv.slice(2);
const planPath = args.find(arg => !arg.startsWith('--'));
const flag = name => args.includes('--' + name);
const option = (name, fallback) => { const i = args.indexOf('--' + name); return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : fallback; };
if (!planPath) { console.error('Usage: node scripts/zach-3d-render-plan.mjs <plan.json> [--out DIR] [--label NAME] [--no-tts] [--fast] [--fps N]'); process.exit(1); }
const outDir = path.resolve(option('out', path.join(ROOT, 'render-output', path.basename(planPath, '.json'))));
const label = option('label', path.basename(planPath, '.json'));
const useTts = !flag('no-tts');
const fastRender = flag('fast');
// --jpeg keeps the full cinematic pipeline (shadows, DOF, bloom) but captures
// frames as JPEG to cut PNG readback cost; the output is still standard profile.
const jpegFrames = flag('jpeg');
// An explicit --fps wins; otherwise the plan's own frame rate is the default,
// mirroring the worker (which renders job.request.fps and asserts the approved
// plan agrees).
const fpsArg = option('fps', '');

function run(command, cmdArgs, cwd, extraEnv = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, cmdArgs, { cwd, env: { ...process.env, ...extraEnv }, stdio: 'inherit', shell: false });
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
  await mkdir(outDir, { recursive: true });
  const rawPlan = JSON.parse(await readFile(planPath, 'utf8'));
  const fps = Number(fpsArg || rawPlan.fps || 30);
  const basePlan = validateZachScenePlan(normalizeZachScenePlanOutput(rawPlan));
  console.log('[render-plan] plan "' + basePlan.title + '": ' + basePlan.scenes.length + ' scenes, '
    + basePlan.characters.length + ' characters, ' + basePlan.assets.length + ' assets, '
    + basePlan.aspectRatio + ' ' + basePlan.resolution + (useTts ? ' with narration' : ' with silent narration bed'));

  const workDir = await mkdtemp(path.join(tmpdir(), 'sba-zach-plan-'));
  const projectDir = path.join(workDir, 'engine');
  await cp(ENGINE, projectDir, { recursive: true, verbatimSymlinks: false, filter: source => !source.endsWith('node_modules') });
  await rm(path.join(projectDir, 'node_modules'), { recursive: true, force: true });
  await symlink(KIT_MODULES, path.join(projectDir, 'node_modules'), process.platform === 'win32' ? 'junction' : 'dir');

  // ---- narration: real TTS per scene, or an estimated silent bed offline ----
  const sceneAudioPaths = [];
  const sceneAudioDurations = [];
  const speechRate = 150;
  for (let index = 0; index < basePlan.scenes.length; index++) {
    const scene = basePlan.scenes[index];
    const speakerId = scene.speakerId || scene.actions.find(action => action.type === 'talk')?.characterId || scene.characters[0];
    const character = basePlan.characters.find(item => item.id === speakerId);
    const voiceId = character?.voiceId || 'host_b';
    const speaker = voiceId === 'host_a' ? 'host_a' : 'host_b';
    const wavPath = path.join(workDir, 'scene-' + index + '.wav');
    let durationSeconds;
    if (useTts) {
      const audioBuffer = await synthesizeLine(scene.narration, speaker, 'dramatic', 1);
      const sourcePath = path.join(workDir, getZachSceneAudioFilenames(index, getAudioExtension(audioBuffer)).sourceFileName);
      await writeFile(sourcePath, audioBuffer);
      await run('ffmpeg', ['-y', '-v', 'error', '-i', sourcePath, '-ar', '44100', '-ac', '2', '-c:a', 'pcm_s16le', wavPath], workDir);
    } else {
      const estimate = estimateNarrationDuration(scene.narration, speechRate);
      await run('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=stereo', '-t', estimate.toFixed(2), '-c:a', 'pcm_s16le', wavPath], workDir);
    }
    const sceneProbe = probe(wavPath);
    durationSeconds = Number(sceneProbe.format?.duration || sceneProbe.streams?.[0]?.duration || 0);
    if (!durationSeconds) throw new Error('Scene ' + scene.id + ' narration has no measurable duration.');
    sceneAudioPaths.push(wavPath);
    sceneAudioDurations.push(durationSeconds);
  }
  const concatList = path.join(workDir, 'narration-files.txt');
  await writeFile(concatList, sceneAudioPaths.map(file => "file '" + file + "'").join('\n') + '\n');
  const audioPath = path.join(workDir, 'narration.wav');
  await run('ffmpeg', ['-y', '-v', 'error', '-f', 'concat', '-safe', '0', '-i', concatList, '-c:a', 'pcm_s16le', audioPath], workDir);
  const audioProbe = probe(audioPath);
  const measuredAudioDuration = Number(audioProbe.format?.duration || audioProbe.streams?.[0]?.duration || 0);
  if (!measuredAudioDuration) throw new Error('Concatenated narration has no measurable duration.');

  // ---- align the approved plan onto the measured narration ----
  const alignedPlan = validateZachScenePlan(alignZachPlanToAudio(basePlan, measuredAudioDuration, sceneAudioDurations));
  await writeFile(path.join(projectDir, 'generated-plan.json'), JSON.stringify(alignedPlan));
  console.log('[render-plan] aligned duration: ' + measuredAudioDuration.toFixed(2) + 's');

  // ---- procedural music + SFX bed ----
  const seed = Number.parseInt(Buffer.from(label).toString('hex').slice(0, 8), 16) >>> 0;
  const audioBed = buildZachAudioBed(alignedPlan, measuredAudioDuration, seed);
  const musicPath = path.join(workDir, 'music-bed.wav');
  await writeFile(musicPath, audioBed.musicBuffer);
  const sfxPaths = [];
  for (const [index, cue] of audioBed.soundEffects.entries()) {
    const cuePath = path.join(workDir, 'sfx-' + index + '.wav');
    await writeFile(cuePath, cue.buffer);
    sfxPaths.push({ path: cuePath, at: cue.at, volume: cue.volume ?? 0.35 });
  }

  // ---- render the silent video through the real engine ----
  const renderEnv = fastRender ? { ZACH_3D_FAST_RENDER: '1' } : jpegFrames ? { ZACH_3D_JPEG_FRAMES: '1' } : {};
  const t0 = Date.now();
  await run(process.execPath, ['render.mjs', 'video', 'silent.mp4', String(fps)], projectDir, renderEnv);
  const renderSeconds = (Date.now() - t0) / 1000;
  console.log('[render-plan] engine render took ' + renderSeconds.toFixed(1) + 's (' + (measuredAudioDuration / renderSeconds).toFixed(2) + 'x realtime)');

  // ---- mix narration + music + SFX ----
  const mixPath = path.join(workDir, 'mixed-audio.m4a');
  const mixArgs = ['-y', '-v', 'error', '-i', audioPath, '-i', musicPath];
  const filterParts = ['[0:a]volume=1.0[narration]', '[1:a]volume=0.24[music]'];
  const mixLabels = ['[narration]', '[music]'];
  for (let index = 0; index < sfxPaths.length; index++) {
    const cue = sfxPaths[index];
    mixArgs.push('-i', cue.path);
    const delay = Math.max(0, Math.round(cue.at * 1000));
    filterParts.push('[' + (index + 2) + ':a]adelay=' + delay + ':all=1,volume=' + Math.max(0, Math.min(1, cue.volume)) + '[sfx' + index + ']');
    mixLabels.push('[sfx' + index + ']');
  }
  filterParts.push(mixLabels.join('') + 'amix=inputs=' + mixLabels.length + ':duration=longest:dropout_transition=0:normalize=0,alimiter=limit=0.95[mix]');
  mixArgs.push('-filter_complex', filterParts.join(';'), '-map', '[mix]', '-t', String(measuredAudioDuration), '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', mixPath);
  await run('ffmpeg', mixArgs, workDir);

  // ---- mux and verify ----
  const finalPath = path.join(outDir, label + '.mp4');
  await run('ffmpeg', [
    '-y', '-v', 'error', '-i', path.join(projectDir, 'silent.mp4'), '-i', mixPath,
    '-map', '0:v:0', '-map', '1:a:0', '-c:v', 'copy', '-c:a', 'copy',
    '-t', String(measuredAudioDuration), '-movflags', '+faststart', finalPath,
  ], workDir);
  const data = probe(finalPath);
  const video = data.streams.find(stream => stream.codec_type === 'video');
  const audio = data.streams.find(stream => stream.codec_type === 'audio');
  if (!video || video.codec_name !== 'h264') throw new Error('Render did not produce an H.264 video stream.');
  if (!audio || audio.codec_name !== 'aac') throw new Error('Render did not produce an AAC audio stream.');
  const vd = Number(video.duration || data.format?.duration || 0);
  const ad = Number(audio.duration || data.format?.duration || 0);
  if (Math.abs(vd - ad) > 0.6) throw new Error('A/V streams out of sync: ' + vd.toFixed(2) + 's vs ' + ad.toFixed(2) + 's');
  console.log('[render-plan] verified ' + label + '.mp4: ' + video.width + 'x' + video.height + ' @' + video.r_frame_rate + 'fps, '
    + Number(data.format?.duration).toFixed(2) + 's, ' + (Number(data.format?.size) / 1024 / 1024).toFixed(2) + ' MB');

  // ---- QC frames so the output can be visually inspected ----
  const framesDir = path.join(outDir, label + '-frames');
  await mkdir(framesDir, { recursive: true });
  const frameCount = Math.max(4, Math.min(24, Math.round(measuredAudioDuration / 4)));
  for (let i = 0; i < frameCount; i++) {
    const at = (measuredAudioDuration * (i + 0.5) / frameCount).toFixed(2);
    await run('ffmpeg', ['-y', '-v', 'error', '-ss', at, '-i', finalPath, '-frames:v', '1', '-q:v', '3', path.join(framesDir, 'frame-' + String(i).padStart(2, '0') + '.jpg')], workDir);
  }
  const substitutions = JSON.parse(await readFile(path.join(projectDir, 'asset-substitutions.json'), 'utf8').catch(() => '[]'));
  if (substitutions.length) console.log('[render-plan] asset substitutions:', JSON.stringify(substitutions));
  await rm(workDir, { recursive: true, force: true });
  console.log('[render-plan] done -> ' + finalPath);
} catch (error) {
  console.error('[render-plan] FAILED: ' + error.message);
  process.exit(1);
}
