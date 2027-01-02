#!/usr/bin/env node
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
import { createClient } from '@supabase/supabase-js';
import { hostname } from 'node:os';
import { randomUUID } from 'node:crypto';
import { cp, mkdtemp, readFile, rm, writeFile, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { generateZachPackage, validateZachScript } from '../lib/zach-3d/pipeline.mjs';
import { alignZachPlanToAudio } from '../lib/zach-3d/audio-sync.mjs';
import { getZachSceneAudioFilenames } from '../lib/zach-3d/audio-paths.mjs';
import { validateZachScenePlan } from '../lib/zach-3d/scene-contract.mjs';
import { buildZachAudioBed } from '../lib/zach-3d/audio-mix.mjs';
import { synthesizeLine, getAudioExtension } from '../lib/podcastTTS.js';
import { uploadFinalVideo } from '../lib/storage/videoStorage.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ENGINE = path.join(ROOT, 'vendor/claude-animation-skills/skills/zach-d-films/engine');
const KIT_MODULES = path.join(ROOT, 'vendor/claude-animation-skills/kit/node_modules');
const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!SUPABASE_URL || !SERVICE_KEY) throw new Error('[zach-3d-worker] Supabase URL and service role key are required.');
const supabase = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { autoRefreshToken: false, persistSession: false } });
const workerId = hostname() + '-zach-3d-' + process.pid + '-' + randomUUID().slice(0, 8);
const pollMs = Math.max(3000, Number(process.env.ZACH_3D_POLL_MS || 12000));
const heartbeatMs = Math.max(10000, Number(process.env.ZACH_3D_HEARTBEAT_MS || 30000));
const renderTimeoutMs = Math.max(60000, Number(process.env.ZACH_3D_RENDER_TIMEOUT_MS || 900000));
const runOnce = process.env.ZACH_3D_RUN_ONCE === '1';
const configuredFastRender = process.env.ZACH_3D_FAST_RENDER || '1';
const configuredV2Engine = process.env.ZACH_3D_ENGINE_V2 === '1';
let stopping = false;

function run(command, args, cwd, timeoutMs = renderTimeoutMs) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd, stdio: 'inherit', env: process.env, shell: false });
    let settled = false;
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      setTimeout(() => child.kill('SIGKILL'), 5000).unref?.();
      finish(new Error(command + ' timed out after ' + timeoutMs + 'ms'));
    }, timeoutMs);
    timer.unref?.();
    const finish = error => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) reject(error); else resolve();
    };
    child.once('error', finish);
    child.once('close', code => code === 0 ? finish() : finish(new Error(command + ' exited with code ' + code)));
  });
}

function probe(file) {
  const result = spawnSync('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', file], { encoding: 'utf8', timeout: 30000 });
  if (result.error || result.status !== 0) throw new Error('ffprobe failed: ' + (result.error?.message || result.stderr || result.status));
  return JSON.parse(result.stdout);
}

function assertMp4(file, request, expectedDuration) {
  const data = probe(file);
  const video = data.streams?.find(stream => stream.codec_type === 'video');
  const audio = data.streams?.find(stream => stream.codec_type === 'audio');
  if (!video || !audio) throw new Error('Final MP4 must contain both video and audio streams.');
  if (video.codec_name !== 'h264') throw new Error('Expected H.264 video, received ' + video.codec_name);
  if (audio.codec_name !== 'aac') throw new Error('Expected AAC audio, received ' + audio.codec_name);
  const base = request.resolution === '720p' ? 720 : 1080;
  const expectedWidth = request.aspectRatio === '16:9' ? Math.round(base * 16 / 9) : base;
  const expectedHeight = request.aspectRatio === '9:16' ? Math.round(base * 16 / 9) : base;
  if (video.width !== expectedWidth || video.height !== expectedHeight) throw new Error('Unexpected video dimensions: ' + video.width + 'x' + video.height);
  const [fpsNumerator, fpsDenominator] = String(video.r_frame_rate || '0/1').split('/').map(Number);
  const actualFps = fpsDenominator ? fpsNumerator / fpsDenominator : 0;
  if (Math.abs(actualFps - Number(request.fps)) > 0.1) throw new Error('Unexpected frame rate: ' + actualFps + ' FPS.');
  const videoDuration = Number(video.duration || data.format?.duration || 0);
  const audioDuration = Number(audio.duration || data.format?.duration || 0);
  if (Math.abs(Number(video.start_time || 0) - Number(audio.start_time || 0)) > 0.15 || Math.abs(videoDuration - audioDuration) > 0.6) throw new Error('Audio/video streams are not synchronized.');
  const duration = Number(data.format?.duration || video.duration || 0);
  if (!duration || Math.abs(duration - expectedDuration) > 0.6) throw new Error('Final MP4 duration does not match the narration timeline.');
  const bytes = Number(data.format?.size || 0);
  if (bytes < 2048) throw new Error('Final MP4 is unexpectedly small.');
  const maxBytes = Math.max(10 * 1024 * 1024, Number(process.env.ZACH_3D_MAX_OUTPUT_BYTES || 512 * 1024 * 1024));
  if (bytes > maxBytes) throw new Error('Rendered MP4 exceeds the configured output size limit.');
  return { duration, bytes, width: video.width, height: video.height, fps: video.r_frame_rate };
}

async function updateOwnedJob(job, patch) {
  const { data, error } = await supabase.from('upstream_template_jobs')
    .update({ ...patch, updated_at: new Date().toISOString() })
    .eq('id', job.id).eq('template_id', 'zach-d-films').eq('claim_token', job.claim_token).eq('status', 'processing')
    .select('id').maybeSingle();
  if (error) throw new Error('Job update failed: ' + error.message);
  if (!data) throw new Error('Zach 3D job lease was lost.');
}

// Liveness beacon: lets the admin UI tell "worker busy / offline" apart from
// "queue not being polled at all". Same pattern as the whiteboard and motion
// workers. Failures never break rendering — the beacon is observability only.
let currentJobId = null;
async function registerWorker() {
  const { error } = await supabase.from('zach_3d_workers').upsert({
    worker_id: workerId,
    last_seen_at: new Date().toISOString(),
    current_job_id: currentJobId,
    info: { pid: process.pid, node: process.version, fast_render: configuredFastRender === '1', v2: configuredV2Engine },
  });
  if (error) console.warn('[zach-3d-worker] liveness update failed:', error.message);
}

async function assertLease(job) {
  const { data, error } = await supabase.from('upstream_template_jobs')
    .select('status,claim_token,cancel_requested').eq('id', job.id).eq('template_id', 'zach-d-films').maybeSingle();
  if (error) throw new Error('Could not verify job lease: ' + error.message);
  if (!data || data.status !== 'processing' || data.claim_token !== job.claim_token || data.cancel_requested) {
    throw new Error('Zach 3D job was cancelled or its worker lease was lost.');
  }
}

async function processJob(job) {
  const v2Requested = job.request?.productionMode === true;
  const v2Enabled = v2Requested && configuredV2Engine;
  process.env.ZACH_3D_ENGINE_V2 = v2Enabled ? '1' : '0';
  const standard = v2Enabled && job.request?.renderProfile === 'standard';
  process.env.ZACH_3D_STANDARD_RENDER = standard ? '1' : '0';
  process.env.ZACH_3D_FAST_RENDER = standard ? '0' : configuredFastRender;
  let workDir = null;
  let lostLease = false;
  currentJobId = job.id;
  const heartbeat = setInterval(() => {
    updateOwnedJob(job, { heartbeat_at: new Date().toISOString() }).catch(error => {
      console.error('[zach-3d-worker] heartbeat failed:', error.message);
      if (/lease was lost/i.test(error.message)) lostLease = true;
    });
    registerWorker().catch(() => {});
  }, heartbeatMs);
  heartbeat.unref?.();

  try {
    if (v2Requested && !v2Enabled) throw new Error('Zach 3D v2 was requested but ZACH_3D_ENGINE_V2 is disabled on this worker. Enable the repository Actions variable before retrying.');
    if (lostLease) throw new Error('Worker lease was lost.');
    let generated;
    if (job.approved_at && job.script && job.scene_plan) {
      const script = validateZachScript(job.script, job.request.durationSeconds, job.request.speechRateWpm, job.request.productionMode ? job.request.productionType : null);
      const scenePlan = validateZachScenePlan(job.scene_plan);
      if (Boolean(job.request?.productionMode) !== (scenePlan.version === 2)) throw new Error('Approved scene-plan version does not match the requested Zach production mode.');
      if (job.request?.productionMode && scenePlan.productionType !== job.request.productionType) throw new Error('Approved scene-plan productionType does not match the classified topic.');
      const normalize = value => String(value).toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
      if (script.title !== scenePlan.title || normalize(scenePlan.scenes.map(scene => scene.narration).join(' ')) !== normalize(script.narration)) throw new Error('Approved scene narration no longer matches the approved script.');
      if (scenePlan.aspectRatio !== job.request.aspectRatio || scenePlan.resolution !== job.request.resolution || scenePlan.fps !== job.request.fps || scenePlan.visualStyle !== job.request.visualStyle) throw new Error('Approved scene output settings do not match the generation request.');
      if (scenePlan.durationSeconds > job.request.durationSeconds * 1.2) throw new Error('Approved scene plan exceeds the requested runtime.');
      generated = { request: job.request, script, scenePlan };
    } else {
      await updateOwnedJob(job, { stage: 'generating_script', progress: 3, stage_message: 'Generating a fact-aware explainer script.', error_message: null });
      generated = await generateZachPackage({
        request: job.request,
        onStage: async stage => {
          const stageData = stage === 'planning_scenes'
            ? { stage, progress: 14, stage_message: 'Planning characters, props, environments, actions and camera shots.' }
            : { stage, progress: 5, stage_message: 'Generating the narration script.' };
          await updateOwnedJob(job, stageData);
        },
      });
      if (generated.request.productionMode !== job.request.productionMode) {
        job.request = generated.request;
        process.env.ZACH_3D_ENGINE_V2 = '0';
        process.env.ZACH_3D_STANDARD_RENDER = '0';
        process.env.ZACH_3D_FAST_RENDER = configuredFastRender;
      }
      await updateOwnedJob(job, {
        request: generated.request,
        script: generated.script, scene_plan: generated.scenePlan,
        variety_audit: { score: generated.varietyAudit?.score ?? 1, findings: generated.varietyAudit?.findings ?? [] },
        variety_repairs: generated.varietyRepairs ?? [],
        total_scenes: generated.scenePlan.scenes.length,
        status: 'awaiting_review', stage: 'awaiting_review', progress: 20,
        stage_message: generated.fallbackReason ? generated.fallbackReason + ' Review the v1 script and scene plan before rendering.' : 'Script and scene plan are ready. Review and approve before rendering.', error_message: null,
        claim_token: null, worker_id: null, claimed_at: null, heartbeat_at: null,
      });
      console.log('[zach-3d-worker] awaiting admin review ' + job.id);
      return;
    }
    await updateOwnedJob(job, { total_scenes: generated.scenePlan.scenes.length, stage: 'generating_audio', progress: 24, stage_message: 'Generating narration with the selected SBA voice.' });
    await assertLease(job);

    workDir = await mkdtemp(path.join(tmpdir(), 'sba-zach-3d-'));
    const speechSpeed = Number(job.request.speechRateWpm || 150) / 150;
    const sceneAudioPaths = [];
    const sceneAudioDurations = [];
    for (let index = 0; index < generated.scenePlan.scenes.length; index++) {
      const scene = generated.scenePlan.scenes[index];
      const speakerId = scene.speakerId || scene.actions.find(action => action.type === 'talk')?.characterId || scene.characters[0];
      if (!Array.isArray(scene.dialogue) || scene.dialogue.length === 0) {
        // Preserve the original v1 single-speaker audio path byte-for-byte.
        const character = generated.scenePlan.characters.find(item => item.id === speakerId);
        const voiceId = character?.voiceId || job.request.voiceId || 'host_b';
        const speaker = /^host_[a-f]$/.test(voiceId) ? voiceId : 'host_b';
        const audioBuffer = await synthesizeLine(scene.narration, speaker, 'dramatic', speechSpeed);
        const { sourceFileName, wavFileName } = getZachSceneAudioFilenames(index, getAudioExtension(audioBuffer));
        const sourcePath = path.join(workDir, sourceFileName);
        const wavPath = path.join(workDir, wavFileName);
        await writeFile(sourcePath, audioBuffer);
        await run('ffmpeg', ['-y', '-v', 'error', '-i', sourcePath, '-ar', '44100', '-ac', '2', '-c:a', 'pcm_s16le', wavPath], workDir, 60000);
        const sceneProbe = probe(wavPath);
        const sceneDuration = Number(sceneProbe.format?.duration || sceneProbe.streams?.[0]?.duration || 0);
        if (!sceneDuration || sceneDuration > 480) throw new Error('TTS returned an invalid duration for scene ' + scene.id + '.');
        sceneAudioPaths.push(wavPath);
        sceneAudioDurations.push(sceneDuration);
      } else {
        const lineWavs = [];
        for (let lineIndex = 0; lineIndex < scene.dialogue.length; lineIndex++) {
          const line = scene.dialogue[lineIndex];
          const character = generated.scenePlan.characters.find(item => item.id === line.characterId);
          const voiceId = character?.voiceId || job.request.voiceId || 'host_b';
          const speaker = /^host_[a-f]$/.test(voiceId) ? voiceId : 'host_b';
          const audioBuffer = await synthesizeLine(line.text, speaker, line.emotion || 'dramatic', speechSpeed);
          const sourcePath = path.join(workDir, 'scene-' + index + '-line-' + lineIndex + '.' + getAudioExtension(audioBuffer));
          const wavPath = path.join(workDir, 'scene-' + index + '-line-' + lineIndex + '.wav');
          await writeFile(sourcePath, audioBuffer);
          await run('ffmpeg', ['-y', '-v', 'error', '-i', sourcePath, '-ar', '44100', '-ac', '2', '-c:a', 'pcm_s16le', wavPath], workDir, 60000);
          lineWavs.push(wavPath);
        }
        const sceneWav = path.join(workDir, 'scene-' + index + '.wav');
        const dialogueList = path.join(workDir, 'scene-' + index + '-dialogue.txt');
        await writeFile(dialogueList, lineWavs.map(file => "file '" + file + "'").join('\n') + '\n');
        await run('ffmpeg', ['-y', '-v', 'error', '-f', 'concat', '-safe', '0', '-i', dialogueList, '-c:a', 'pcm_s16le', sceneWav], workDir, 90000);
        const sceneProbe = probe(sceneWav);
        const sceneDuration = Number(sceneProbe.format?.duration || sceneProbe.streams?.[0]?.duration || 0);
        if (!sceneDuration || sceneDuration > 480) throw new Error('TTS returned an invalid duration for scene ' + scene.id + '.');
        sceneAudioPaths.push(sceneWav);
        sceneAudioDurations.push(sceneDuration);
      }
    }
    const concatList = path.join(workDir, 'narration-files.txt');
    await writeFile(concatList, sceneAudioPaths.map(file => "file '" + file + "'").join('\n') + '\n');
    const audioPath = path.join(workDir, 'narration.wav');
    await run('ffmpeg', ['-y', '-v', 'error', '-f', 'concat', '-safe', '0', '-i', concatList, '-c:a', 'pcm_s16le', audioPath], workDir, 180000);
    const audioProbe = probe(audioPath);
    const measuredAudioDuration = Number(audioProbe.format?.duration || audioProbe.streams?.[0]?.duration || 0);
    if (!measuredAudioDuration || measuredAudioDuration > 480) throw new Error('Concatenated TTS narration has an invalid duration.');

    let alignedPlan = alignZachPlanToAudio(generated.scenePlan, measuredAudioDuration, sceneAudioDurations);
    alignedPlan = validateZachScenePlan(alignedPlan);
    if (Boolean(job.request?.productionMode) !== (alignedPlan.version === 2)) throw new Error('Generated scene-plan version does not match the requested Zach production mode.');
    if (job.request?.productionMode && alignedPlan.productionType !== job.request.productionType) throw new Error('Generated scene-plan productionType does not match the classified topic.');
    const seed = Number.parseInt(job.id.replace(/-/g, '').slice(0, 8), 16) >>> 0;
    const audioBed = buildZachAudioBed(alignedPlan, measuredAudioDuration, seed);
    const musicPath = path.join(workDir, 'music-bed.wav');
    await writeFile(musicPath, audioBed.musicBuffer);
    const sfxPaths = [];
    for (const [index, cue] of audioBed.soundEffects.entries()) {
      const cuePath = path.join(workDir, 'sfx-' + index + '.wav');
      await writeFile(cuePath, cue.buffer);
      sfxPaths.push({ path: cuePath, at: cue.at, volume: cue.volume ?? 0.35 });
    }
    await updateOwnedJob(job, { scene_plan: alignedPlan, stage: 'preparing_assets', progress: 34, stage_message: 'Preparing original Zach rigs, procedural props, music and sound effects.' });
    await assertLease(job);

    const projectDir = path.join(workDir, 'engine');
    await cp(ENGINE, projectDir, { recursive: true });
    await writeFile(path.join(projectDir, 'src/v2-foundations.mjs'), await readFile(path.join(ROOT, 'lib/zach-3d/v2-foundations.mjs')));
    // a stray node_modules symlink inside the engine would make the fresh
    // kit link below fail with EEXIST, so always clear it first
    await rm(path.join(projectDir, 'node_modules'), { recursive: true, force: true });
    await symlink(KIT_MODULES, path.join(projectDir, 'node_modules'), process.platform === 'win32' ? 'junction' : 'dir');
    await writeFile(path.join(projectDir, 'generated-plan.json'), JSON.stringify(alignedPlan));
    await updateOwnedJob(job, { stage: 'rendering_scenes', progress: 40, current_scene: 0, stage_message: 'Rendering the generated scenes in the original Three.js engine.' });
    await assertLease(job);
    const fps = String(job.request.fps || 30);
    const progressFile = path.join(projectDir, '.render-progress.json');
    let lastProgressScene = 0;
    const progressTimer = setInterval(async () => {
      try {
        const progress = JSON.parse(await readFile(progressFile, 'utf8'));
        if (progress.currentScene !== lastProgressScene) {
          lastProgressScene = progress.currentScene;
          const percent = 40 + Math.round(35 * progress.currentScene / Math.max(1, progress.totalScenes));
          await updateOwnedJob(job, { current_scene: progress.currentScene, total_scenes: progress.totalScenes, progress: Math.min(78, percent), stage_message: 'Rendering scene ' + progress.currentScene + ' of ' + progress.totalScenes + ' in the original Zach engine.' });
        }
      } catch { /* progress file is created after the first scene starts */ }
    }, 4000);
    progressTimer.unref?.();
    try { await run(process.execPath, ['render.mjs', 'video', 'silent.mp4', fps], projectDir, renderTimeoutMs); }
    finally { clearInterval(progressTimer); }
    await updateOwnedJob(job, { stage: 'combining_audio', progress: 82, stage_message: 'Mixing narration, generated music and timed sound effects.' });
    await assertLease(job);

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
    await run('ffmpeg', mixArgs, workDir, 180000);

    let assetSubstitutions = [];
    try { assetSubstitutions = JSON.parse(await readFile(path.join(projectDir, 'asset-substitutions.json'), 'utf8')); } catch { /* older renderers may not write a substitution report */ }
    await updateOwnedJob(job, { asset_substitutions: assetSubstitutions });

    const silentPath = path.join(projectDir, 'silent.mp4');
    const finalPath = path.join(projectDir, 'zach-final.mp4');
    await updateOwnedJob(job, { stage: 'encoding_video', progress: 86, stage_message: 'Muxing the soundtrack into the final H.264/AAC MP4.' });
    await run('ffmpeg', [
      '-y', '-v', 'error', '-i', silentPath, '-i', mixPath,
      '-map', '0:v:0', '-map', '1:a:0', '-c:v', 'copy', '-c:a', 'copy',
      '-t', String(measuredAudioDuration), '-movflags', '+faststart', finalPath,
    ], projectDir, 180000);
    await updateOwnedJob(job, { stage: 'verifying_output', progress: 90, stage_message: 'Checking MP4 codecs, dimensions, frame rate, duration and A/V synchronization.' });
    const verified = assertMp4(finalPath, job.request, measuredAudioDuration);
    await updateOwnedJob(job, { stage: 'uploading_video', progress: 93, duration_seconds: verified.duration, stage_message: 'Uploading the verified MP4 through SBA video storage.' });
    await assertLease(job);
    const buffer = await readFile(finalPath);
    const uploaded = await uploadFinalVideo({
      supabase,
      bucket: 'lesson-videos',
      storagePath: 'zach-3d/' + job.id + '.mp4',
      buffer,
      contentType: 'video/mp4',
    });
    await updateOwnedJob(job, {
      status: 'completed', stage: 'completed', progress: 100,
      stage_message: 'Narrated Zach 3D MP4 uploaded and verified.',
      video_url: uploaded.videoUrl, storage_provider: uploaded.provider,
      storage_path: uploaded.storagePath, bytes: uploaded.bytes,
      duration_seconds: verified.duration, error_message: null,
      completed_at: new Date().toISOString(), claim_token: null,
      worker_id: null, claimed_at: null, heartbeat_at: null,
    });
    console.log('[zach-3d-worker] completed ' + job.id + ' ' + uploaded.videoUrl);
  } catch (error) {
    console.error('[zach-3d-worker] failed ' + job.id + ':', error);
    // max_attempts default in the migration is 5; keep code and DB in sync.
    const retry = Number(job.attempt_count || 1) < Number(job.max_attempts || 5);
    const { data: failedJob, error: persistError } = await supabase.from('upstream_template_jobs').update({
      status: retry ? 'queued' : 'failed',
      stage: retry ? 'retry_wait' : 'failed',
      progress: retry ? 0 : 100,
      stage_message: retry ? 'Render failed; queued for an automatic retry.' : 'Render failed after the retry limit.',
      error_message: String(error.message || error).slice(0, 3000),
      claim_token: null, worker_id: null, claimed_at: null, heartbeat_at: null,
      updated_at: new Date().toISOString(),
    }).eq('id', job.id).eq('template_id', 'zach-d-films').eq('claim_token', job.claim_token).eq('status', 'processing')
      .select('id').maybeSingle();
    if (persistError) {
      throw new Error(`Zach job failed (${error.message || error}) and failure state could not be saved (${persistError.message}).`);
    }
    // Zero matched rows means the lease was already released (cancelled or
    // reclaimed by another worker). The render error must not vanish silently.
    if (!failedJob) {
      console.warn('[zach-3d-worker] failure state was not saved (lease already released for ' + job.id + '):',
        String(error.message || error).slice(0, 400));
    }
    throw error;
  } finally {
    clearInterval(heartbeat);
    currentJobId = null;
    registerWorker().catch(() => {});
    if (workDir) await rm(workDir, { recursive: true, force: true }).catch(error => console.warn('[zach-3d-worker] temp cleanup failed:', error.message));
  }
}

async function tick() {
  const { data, error } = await supabase.rpc('claim_zach_3d_job', { p_worker_id: workerId });
  if (error) throw new Error('[zach-3d-worker] claim RPC failed: ' + error.message);
  const job = Array.isArray(data) ? data[0] : data;
  if (!job) return false;
  console.log('[zach-3d-worker] claimed ' + job.id + ' attempt ' + job.attempt_count);
  await processJob(job);
  return true;
}

async function main() {
  console.log('[zach-3d-worker] ' + workerId + ' polling every ' + pollMs + 'ms');
  await registerWorker();
  do {
    const worked = await tick();
    if (runOnce) break;
    if (!worked) {
      await registerWorker().catch(() => {});
      await new Promise(resolve => setTimeout(resolve, pollMs));
    }
  } while (!stopping);
}
process.on('SIGINT', () => { stopping = true; });
process.on('SIGTERM', () => { stopping = true; });
main().catch(error => { console.error('[zach-3d-worker] fatal:', error); process.exit(1); });
