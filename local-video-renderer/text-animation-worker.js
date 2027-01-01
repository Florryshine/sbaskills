#!/usr/bin/env bun
// Text Animation Video Engine — durable worker.
// Claims text_animation_jobs atomically (claim_text_animation_job RPC),
// heartbeats the lease, plans the kinetic-typography storyboard (LLM with a
// deterministic fallback), synthesizes narration + a music bed, renders with
// the shared SBA Remotion bundle, validates the MP4 (black frames, duration,
// dimensions, codecs) and registers the video in the content library.
// Same contract as motion-graphics-worker.js.

import 'dotenv/config';
import { createClient } from '@supabase/supabase-js';
import { hostname, tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { uploadFinalVideo, uploadStoredAsset } from '../lib/storage/videoStorage.js';

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!SUPABASE_URL || !SERVICE_ROLE_KEY) {
  console.error('[text-animation-worker] Supabase URL and service-role key are required.');
  process.exit(1);
}
const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const require = createRequire(import.meta.url);
const REPO_ROOT = process.cwd();
const WORKER_ID = `${hostname()}-text-anim-${process.pid}-${randomUUID().slice(0, 8)}`;
const POLL_MS = Math.max(3000, Number(process.env.TEXT_ANIMATION_POLL_MS || 12000));
const HEARTBEAT_MS = Math.max(10000, Number(process.env.TEXT_ANIMATION_HEARTBEAT_MS || 25000));
const RUN_ONCE = process.env.TEXT_ANIMATION_RUN_ONCE === '1';
const ASSET_STORAGE_PREFIX = 'media/text-animations';
const VIDEO_BUCKET = 'lesson-videos';
const MAX_RUN_MS = Number(process.env.TEXT_ANIMATION_RUN_ONCE_MAX_MS || 40 * 60 * 1000);
let stopping = false;
let currentJobId = null;
let lastClaimError = null;

const { planTextAnimationVideo, narrationWordsForScene } = await import('../lib/text-animations/planner.mjs');
const { buildMusicPlan } = await import('../lib/motion/direction-engine.js');
const { renderMusicBed } = await import('../lib/motion/audio/music.js');
const { buildSfxKit } = await import('../lib/motion/audio/sfx.js');
const { synthesizeLine, getAudioMimeType, getAudioExtension } = await import('../lib/podcastTTS.js');
const { normalizeAudio } = await import('../lib/whiteboard/audio.js');
const { wordsFor, estimateDurationSeconds } = await import('../lib/motion/estimate.js');
const { sceneBoundariesFromDurations } = await import('../lib/motion/production.mjs');
const { validateRenderedVideo } = await import('../lib/video-validation.mjs');

function log(...args) { console.log('[text-animation-worker]', ...args); }

function assertLease(job) {
  if (job.leaseLost) throw new Error('Text animation job lease was lost; this worker will not save stale results.');
}

async function registerWorker() {
  const { error } = await supabase.from('text_animation_workers').upsert({
    worker_id: WORKER_ID, last_seen_at: new Date().toISOString(),
    current_job_id: currentJobId,
    info: { node: process.version, bun: typeof Bun !== 'undefined' ? Bun.version : null, last_error: lastClaimError },
  });
  if (error) log('worker liveness update failed:', error.message);
}

async function heartbeat(job) {
  const { data, error } = await supabase.rpc('text_animation_job_heartbeat', {
    p_job_id: job.id, p_claim_token: job.claim_token,
    p_stage: job.stage || null, p_progress: job.progress ?? null, p_message: job.stage_message || null,
  });
  if (error) throw new Error('Heartbeat failed: ' + error.message);
  if (data !== true) throw new Error('Text animation job lease was lost.');
}

async function setStage(job, stage, progress, message) {
  assertLease(job);
  job.stage = stage;
  job.progress = Math.max(0, Math.min(100, Math.round(progress)));
  job.stage_message = String(message || '').slice(0, 300);
  const { data: ownedJob, error } = await supabase.from('text_animation_jobs').update({
    stage, progress: job.progress, stage_message: job.stage_message, updated_at: new Date().toISOString(),
  }).eq('id', job.id).eq('claim_token', job.claim_token).eq('status', 'processing').select('id').maybeSingle();
  if (error) throw new Error('Could not update job progress: ' + error.message);
  if (!ownedJob) { job.leaseLost = true; throw new Error('Text animation job lease was lost.'); }
  const { error: projectError } = await supabase.from('text_animation_projects').update({
    stage, progress: job.progress, stage_message: job.stage_message, updated_at: new Date().toISOString(),
  }).eq('id', job.project_id);
  if (projectError) throw new Error('Could not update project progress: ' + projectError.message);
}

async function failJob(job, error) {
  const message = String(error?.message || error || 'Unknown text animation worker error').slice(0, 1800);
  const { data: failedJob, error: failError } = await supabase.from('text_animation_jobs').update({
    status: 'failed', stage: 'failed', stage_message: 'Job failed',
    error_message: message, claim_token: null, worker_id: null,
    claimed_at: null, heartbeat_at: null, updated_at: new Date().toISOString(),
  }).eq('id', job.id).eq('claim_token', job.claim_token).select('id').maybeSingle();
  if (failError) log('could not record job failure:', failError.message);
  if (!failedJob) return; // lease reclaimed by another worker; never overwrite
  const projectStatus = job.job_type === 'plan' ? 'queued' : 'failed';
  await supabase.from('text_animation_projects').update({
    status: projectStatus, stage: 'failed',
    stage_message: job.job_type === 'plan'
      ? 'Planning failed — you can retry it from the studio.'
      : 'Production failed',
    error_message: message, updated_at: new Date().toISOString(),
  }).eq('id', job.project_id);
  log('job failed:', job.id, message);
}

async function loadProject(job) {
  const { data, error } = await supabase.from('text_animation_projects').select('*').eq('id', job.project_id).maybeSingle();
  if (error) throw new Error('Project lookup failed: ' + error.message);
  if (!data) throw new Error('Text animation project no longer exists.');
  return data;
}

function wavDuration(buffer) {
  try {
    if (buffer.length < 44 || buffer.toString('latin1', 0, 4) !== 'RIFF') return null;
    let offset = 12, byteRate = null, dataSize = null;
    while (offset + 8 <= buffer.length) {
      const id = buffer.toString('latin1', offset, offset + 4);
      const size = buffer.readUInt32LE(offset + 4);
      if (id === 'fmt ') byteRate = buffer.readUInt32LE(offset + 16);
      if (id === 'data') { dataSize = size; break; }
      offset += 8 + size + (size % 2);
    }
    const seconds = byteRate && dataSize ? dataSize / byteRate : NaN;
    return Number.isFinite(seconds) && seconds > 0.2 ? seconds : null;
  } catch { return null; }
}

function probeDuration(file, text, buffer) {
  const exactWav = wavDuration(buffer);
  if (exactWav) return Promise.resolve(exactWav);
  return new Promise((resolve) => {
    const child = spawn('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]);
    let out = '';
    const timer = setTimeout(() => child.kill('SIGKILL'), 12000);
    child.stdout.on('data', (d) => { out += d.toString(); });
    child.on('close', (code) => {
      clearTimeout(timer);
      const n = code === 0 ? Number.parseFloat(out.trim()) : NaN;
      resolve(Number.isFinite(n) && n > 0 ? n : estimateDurationSeconds(text));
    });
    child.on('error', () => { clearTimeout(timer); resolve(estimateDurationSeconds(text)); });
  });
}

async function uploadAsset(buffer, storagePath, contentType) {
  const stored = await uploadStoredAsset({ supabase, bucket: 'lesson-videos', storagePath: `${ASSET_STORAGE_PREFIX}/${storagePath}`, buffer, contentType });
  return stored.url;
}

// ---------------------------------------------------------------------------
// Planning stage: topic/message -> storyboard scenes.
async function makePlan(job, project) {
  await setStage(job, 'planning', 8, 'Planning the video: objective, script and kinetic scenes...');
  const plan = await planTextAnimationVideo({
    inputMode: project.input_mode || project.source || 'topic',
    text: project.input_text || project.topic || project.title,
    script: project.script_text || null,
    targetDurationSeconds: project.target_duration_seconds || null,
    animation: project.animation || 'auto',
  });
  if (!plan.scenes?.length) throw new Error('The planner produced no scenes.');

  assertLease(job);
  const { error } = await supabase.from('text_animation_projects').update({
    title: (plan.topic || project.title).slice(0, 180),
    script_text: plan.script,
    plan: { objective: plan.objective, audience: plan.audience, usedAI: plan.usedAI, llmError: plan.llmError, estimatedTotalSeconds: plan.estimatedTotalSeconds },
    scenes: plan.scenes,
    status: 'plan_ready', stage: 'plan_ready', progress: 100,
    stage_message: 'Storyboard ready — review the scenes, then render.',
    error_message: null, updated_at: new Date().toISOString(),
  }).eq('id', project.id);
  if (error) throw new Error('Could not save the storyboard: ' + error.message);
  log('plan ready:', plan.scenes.length, 'scenes, ~', plan.estimatedTotalSeconds, 's, usedAI:', plan.usedAI);
  return plan;
}

// ---------------------------------------------------------------------------
// Narration + music stage (checkpointed per scene).
async function narrateScenes(job, project, scenes) {
  const existing = project.narration && typeof project.narration === 'object' ? { ...project.narration } : {};
  const workDir = path.join(tmpdir(), 'sba-text-anim', job.id);
  await mkdir(workDir, { recursive: true });

  for (let i = 0; i < scenes.length; i++) {
    assertLease(job);
    const scene = scenes[i];
    if (existing[scene.id]?.audioUrl && existing[scene.id]?.durationSeconds) {
      scene.durationSeconds = existing[scene.id].durationSeconds;
      continue;
    }
    await setStage(job, 'narrating', 16 + (i / scenes.length) * 34, `Narrating scene ${i + 1}/${scenes.length}: "${scene.text.slice(0, 40)}"`);
    let buffer = null, mimeType = null, ext = 'mp3';
    try {
      let raw = null, lastTtsError = null;
      for (let attempt = 1; attempt <= 3 && !raw; attempt += 1) {
        assertLease(job);
        try { raw = await synthesizeLine(scene.narration, project.voice_id || 'host_a', 'neutral'); }
        catch (e) {
          lastTtsError = e;
          if (attempt < 3) await new Promise((r) => setTimeout(r, attempt * 2000));
        }
      }
      if (!raw) throw lastTtsError || new Error('TTS returned no audio');
      const source = Buffer.isBuffer(raw) ? raw : Buffer.from(raw);
      const normalized = normalizeAudio(source, getAudioMimeType(source));
      buffer = normalized.buffer;
      mimeType = normalized.mimeType || getAudioMimeType(buffer);
      ext = mimeType === 'audio/wav' ? 'wav' : getAudioExtension(buffer);
    } catch (ttsError) {
      throw new Error(`Narration failed for scene "${scene.id}" after 3 attempts: ${String(ttsError.message).slice(0, 200)}. The job was not rendered so a silent video is not marked successful; retry once TTS is available.`);
    }
    const localFile = path.join(workDir, `${scene.id}.${ext}`);
    const storagePath = `narration/${project.id}/${scene.id}.${ext}`;
    await writeFile(localFile, buffer);
    const durationSeconds = await probeDuration(localFile, scene.narration, buffer);
    const audioUrl = await uploadAsset(buffer, storagePath, mimeType);
    existing[scene.id] = {
      sceneId: scene.id, audioUrl, storagePath,
      durationSeconds: Number(durationSeconds.toFixed(3)),
      words: wordsFor(scene.narration, durationSeconds),
    };
    scene.durationSeconds = existing[scene.id].durationSeconds;
    assertLease(job);
    const { error: saveError } = await supabase.from('text_animation_projects')
      .update({ narration: existing, updated_at: new Date().toISOString() }).eq('id', project.id);
    if (saveError) throw new Error('Could not checkpoint narration: ' + saveError.message);
  }

  // Music bed aligned to the measured scene boundaries.
  await setStage(job, 'audio', 54, 'Composing the music bed...');
  const audioMeta = { ...(project.audio_meta && typeof project.audio_meta === 'object' ? project.audio_meta : {}) };
  if (!audioMeta.music?.url) {
    const totalSeconds = scenes.reduce((a, s) => a + (s.durationSeconds || 2.5), 0);
    const styleByPreset = { cinematic: 'cinematic', minimal: 'chill', neon: 'tech', editorial: 'chill', impact: 'pulse' };
    const musicPlan = buildMusicPlan({
      direction: { id: 'text-animations', musicKit: styleByPreset[project.preset] || 'pulse' },
      scenes,
      seed: 2027,
      totalDuration: totalSeconds,
    });
    const music = renderMusicBed({
      musicPlan: { ...musicPlan, sceneBoundaries: sceneBoundariesFromDurations(scenes) },
      totalDuration: totalSeconds,
      narrationWindows: [],
      seed: 2027,
    });
    const musicPath = `music/${project.id}/bed.wav`;
    const musicUrl = await uploadAsset(music.wav, musicPath, 'audio/wav');
    audioMeta.music = { url: musicUrl, storagePath: musicPath, durationSeconds: music.durationSeconds };
    log('music bed rendered:', `${(music.wav.length / 1024 / 1024).toFixed(1)}MB`, `${music.durationSeconds.toFixed(1)}s`);
  }

  // Subtle emphasis SFX on each scene cut.
  if (!audioMeta.sfx) {
    const kit = buildSfxKit(['impact', 'whoosh'], 2027);
    const sfxMap = {};
    for (const scene of scenes) {
      sfxMap[scene.id] = [];
      if (kit.impact) {
        const sfxPath = `sfx/${project.id}/${scene.id}-impact.wav`;
        const url = await uploadAsset(kit.impact.buffer, sfxPath, 'audio/wav');
        sfxMap[scene.id].push({ type: 'impact', url, at: 0.15, strength: 0.35, durationSeconds: kit.impact.durationSeconds });
      }
    }
    audioMeta.sfx = sfxMap;
  }

  assertLease(job);
  await setStage(job, 'audio', 64, 'Audio package ready.');
  const { error: audioSaveError } = await supabase.from('text_animation_projects').update({
    audio_meta: audioMeta, narration: existing, scenes, updated_at: new Date().toISOString(),
  }).eq('id', project.id);
  if (audioSaveError) throw new Error('Could not save the audio package: ' + audioSaveError.message);
  await rm(workDir, { recursive: true, force: true }).catch(() => {});
  return { narration: existing, audioMeta };
}

// ---------------------------------------------------------------------------
// Render stage — shared Remotion bundle, then the output validation gate.
async function renderVideo(job, project, scenes) {
  const orientation = project.orientation || '9:16';
  const dims = orientation === '16:9' ? { width: 1920, height: 1080 }
    : orientation === '1:1' ? { width: 1080, height: 1080 }
    : { width: 1080, height: 1920 };
  const inputProps = {
    scenes,
    preset: project.preset || 'impact',
    animation: project.animation || 'auto',
    brand: project.brand_line || 'Shiney Brain Academy',
    orientation,
    subtitles: project.subtitles !== false,
    audio: {
      musicUrl: project.audio_meta?.music?.url || null,
      musicVolume: 0.55,
      narration: project.narration || {},
      sfx: project.audio_meta?.sfx || {},
      narrationVolume: 1,
    },
  };
  const outDir = path.join(tmpdir(), 'sba-text-anim-render');
  await mkdir(outDir, { recursive: true });
  const outputLocation = path.join(outDir, `${project.id}.mp4`);
  await setStage(job, 'rendering', 70, 'Bundling the Text Animation composition...');
  const { bundle } = await import('@remotion/bundler');
  const { selectComposition, renderMedia } = await import('@remotion/renderer');
  const entryPoint = path.join(REPO_ROOT, 'remotion', 'index.js');
  const serveUrl = await bundle({ entryPoint });
  assertLease(job);
  const composition = await selectComposition({
    serveUrl, id: 'TextAnimationsVideo', inputProps, timeoutInMilliseconds: 120000,
  });
  await supabase.from('text_animation_projects').update({
    status: 'rendering', stage: 'rendering', stage_message: 'Rendering kinetic typography...',
    updated_at: new Date().toISOString(),
  }).eq('id', project.id);
  await setStage(job, 'rendering', 74, 'Rendering kinetic typography...');
  let lastProgressWrite = 0;
  await renderMedia({
    composition: { ...composition, width: dims.width, height: dims.height },
    serveUrl, codec: 'h264', outputLocation, inputProps,
    concurrency: Math.max(1, Math.min(4, Number(process.env.TEXT_ANIMATION_RENDER_CONCURRENCY || 2))),
    onProgress: ({ progress }) => {
      const now = Date.now();
      if (now - lastProgressWrite < 2500 && progress < 1) return;
      lastProgressWrite = now;
      const value = 74 + Math.round(progress * 18);
      setStage(job, 'rendering', value, `Rendering kinetic typography: ${Math.round(progress * 100)}%`).catch((err) => log('progress update failed:', err.message));
    },
  });
  assertLease(job);
  const buffer = await readFile(outputLocation);
  if (!buffer.length) throw new Error('Remotion produced an empty MP4.');

  const plannedSeconds = composition.durationInFrames / composition.fps;
  let verification;
  try {
    verification = await validateRenderedVideo(outputLocation, {
      width: dims.width, height: dims.height, fps: composition.fps,
      expectedDurationSeconds: plannedSeconds,
      durationToleranceSeconds: Math.max(1.5, plannedSeconds * 0.08),
      requireAudio: true,
      maxBlackRunSeconds: 0.9,
      maxBlackFrameRatio: 0.06,
    });
  } catch (error) {
    throw new Error(`Rendered text animation failed output validation: ${error.message}`);
  }
  log('output verified:', `${verification.durationSeconds.toFixed(2)}s`, `${verification.width}x${verification.height}`,
    `${verification.videoCodec}/${verification.audioCodec}`, `black=${verification.blackSeconds ?? 0}s`);
  return { outputLocation, buffer, durationSeconds: verification.durationSeconds || plannedSeconds, dimensions: dims };
}

async function registerVideo(job, project, rendered) {
  await setStage(job, 'uploading', 95, 'Uploading the video and registering it in the SBA content library...');
  const slug = String(project.title || 'text-animation').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'text-animation';
  const storagePath = `text-animations/${project.id}/${slug}.mp4`;
  const stored = await uploadFinalVideo({ supabase, bucket: VIDEO_BUCKET, storagePath, buffer: rendered.buffer });
  const videoUrl = stored.videoUrl;

  assertLease(job);
  const metadata = {
    engine: 'text-animations', text_animation_project_id: project.id, text_animation_job_id: job.id,
    title: project.title, caption: '', description: '', hashtags: [],
    video_url: videoUrl, video_storage_path: storagePath, storage_provider: stored.provider,
    durationSeconds: rendered.durationSeconds, orientation: project.orientation, mime: 'video/mp4',
    preset: project.preset, rendered_at: new Date().toISOString(),
  };
  let assetId = project.content_asset_id || null;
  if (!assetId) {
    const { data: existingAsset, error } = await supabase.from('content_assets').select('id')
      .contains('metadata', { text_animation_project_id: project.id }).limit(1).maybeSingle();
    if (error) throw new Error('Content asset recovery lookup failed: ' + error.message);
    assetId = existingAsset?.id || null;
  }
  if (assetId) {
    const { error } = await supabase.from('content_assets').update({
      title: project.title, body: '', metadata, asset_type: 'creator_video', format: 'video', status: 'draft',
    }).eq('id', assetId);
    if (error) throw new Error('Content asset update failed: ' + error.message);
  } else {
    const { data, error } = await supabase.from('content_assets').insert({
      asset_type: 'creator_video', format: 'video', title: project.title, body: '',
      metadata, status: 'draft',
    }).select('id').single();
    if (error) throw new Error('Content asset insert failed: ' + error.message);
    assetId = data.id;
  }
  assertLease(job);
  const mediaPayload = {
    content_asset_id: assetId, media_type: 'video', role: 'primary', position: 0,
    url: videoUrl, storage_path: storagePath, mime_type: 'video/mp4',
    width: rendered.dimensions.width, height: rendered.dimensions.height,
    duration_seconds: rendered.durationSeconds, file_size_bytes: rendered.buffer.length,
    source: 'render', alt_text: project.title,
  };
  let mediaId = project.media_file_id || null;
  if (!mediaId) {
    const { data: foundMedia, error } = await supabase.from('media_files').select('id')
      .eq('content_asset_id', assetId).eq('media_type', 'video').eq('role', 'primary').maybeSingle();
    if (error) throw new Error('Media recovery lookup failed: ' + error.message);
    mediaId = foundMedia?.id || null;
  }
  if (mediaId) {
    const { error } = await supabase.from('media_files').update(mediaPayload).eq('id', mediaId);
    if (error) throw new Error('Media file update failed: ' + error.message);
  } else {
    const { data, error } = await supabase.from('media_files').insert(mediaPayload).select('id').single();
    if (error) throw new Error('Media file insert failed: ' + error.message);
    mediaId = data.id;
  }
  assertLease(job);
  const { error: projectError } = await supabase.from('text_animation_projects').update({
    status: 'ready', stage: 'done', progress: 100, stage_message: 'Text animation video is ready.',
    video_url: videoUrl, video_storage_path: storagePath, storage_provider: stored.provider,
    video_size_bytes: rendered.buffer.length, duration_seconds: rendered.durationSeconds,
    content_asset_id: assetId, media_file_id: mediaId, error_message: null,
    updated_at: new Date().toISOString(),
  }).eq('id', project.id);
  if (projectError) throw new Error('Could not mark project ready: ' + projectError.message);
  await rm(rendered.outputLocation, { force: true }).catch(() => {});
  return { assetId, mediaId, videoUrl, storagePath };
}

async function processJob(job) {
  currentJobId = job.id;
  job.leaseLost = false;
  const timer = setInterval(async () => {
    try { await heartbeat(job); }
    catch (error) { job.leaseLost = true; log('heartbeat:', error.message); }
    registerWorker().catch(() => {});
  }, HEARTBEAT_MS);
  timer.unref?.();
  try {
    let project = await loadProject(job);
    if (job.job_type === 'plan') {
      await makePlan(job, project);
    } else if (job.job_type === 'render') {
      if (!project.scenes?.length) throw new Error('Generate the storyboard first.');
      await narrateScenes(job, project, project.scenes);
      assertLease(job);
      project = await loadProject(job);
      const rendered = await renderVideo(job, project, project.scenes);
      const saved = await registerVideo(job, project, rendered);
      log('render complete:', saved.videoUrl);
    } else {
      throw new Error('Unsupported text animation job type: ' + job.job_type);
    }
    assertLease(job);
    const { data: completedJob, error: completeError } = await supabase.from('text_animation_jobs').update({
      status: 'completed', stage: 'done', progress: 100, stage_message: 'Completed',
      result: { completedAt: new Date().toISOString() }, completed_at: new Date().toISOString(),
      claim_token: null, worker_id: null, claimed_at: null, heartbeat_at: null,
      updated_at: new Date().toISOString(),
    }).eq('id', job.id).eq('claim_token', job.claim_token).select('id').maybeSingle();
    if (completeError) throw new Error('Could not mark job completed: ' + completeError.message);
    if (!completedJob) throw new Error('Text animation job lease was lost before completion could be recorded.');
    log('completed', job.job_type, job.id);
  } catch (error) {
    await failJob(job, error);
  } finally {
    clearInterval(timer);
    currentJobId = null;
    await registerWorker().catch(() => {});
  }
}

async function tick() {
  await registerWorker();
  const { data, error } = await supabase.rpc('claim_text_animation_job', { p_worker_id: WORKER_ID });
  if (error) {
    lastClaimError = error.message;
    log('claim failed:', error.message);
    return 'error';
  }
  lastClaimError = null;
  const job = Array.isArray(data) ? data[0] : data;
  if (!job) return 'idle';
  log('claimed', job.job_type, job.id, 'attempt', job.attempt_count);
  await processJob(job);
  return 'processed';
}

async function runOnce() {
  const started = Date.now();
  let count = 0;
  while (!stopping && Date.now() - started < MAX_RUN_MS) {
    const result = await tick().catch((error) => { log('tick failed:', error.message); return 'error'; });
    if (result !== 'processed') break;
    count++;
  }
  log('run-once finished:', count, 'job(s)');
  if (lastClaimError) {
    console.error('[text-animation-worker] exiting non-zero because the queue claim failed:', lastClaimError);
    process.exit(1);
  }
  process.exit(0);
}

async function loop() {
  if (stopping) return;
  await tick().catch((error) => log('tick failed:', error.message));
  if (!stopping) setTimeout(loop, POLL_MS);
}

process.on('SIGINT', () => { stopping = true; log('stopping after current job'); });
process.on('SIGTERM', () => { stopping = true; log('stopping after current job'); });
log(WORKER_ID, 'polling every', POLL_MS, 'ms');
if (RUN_ONCE) runOnce();
else loop();
