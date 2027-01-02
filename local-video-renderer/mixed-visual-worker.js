#!/usr/bin/env bun
// Mixed Visual Studio — durable multi-engine production worker.
// Claims mixed_visual_jobs atomically (claim_mixed_visual_job RPC), heartbeats
// the lease, then: plan the multi-engine segments (topic or supplied script),
// narrate each segment (shared narration timeline), render each segment with
// its engine's real production adapter, concatenate, mix a shared music bed,
// validate the final MP4 (dimensions, duration, codecs, black frames), upload
// to R2 and register the video in the SBA content library.

import 'dotenv/config';
import { createClient } from '@supabase/supabase-js';
import { hostname, tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { uploadFinalVideo } from '../lib/storage/videoStorage.js';

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!SUPABASE_URL || !SERVICE_ROLE_KEY) {
  console.error('[mixed-visual-worker] Supabase URL and service-role key are required.');
  process.exit(1);
}
const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const require = createRequire(import.meta.url);
const REPO_ROOT = process.cwd();
const WORKER_ID = `${hostname()}-mixed-${process.pid}-${randomUUID().slice(0, 8)}`;
const POLL_MS = Math.max(3000, Number(process.env.MIXED_VISUAL_POLL_MS || 12000));
const HEARTBEAT_MS = Math.max(10000, Number(process.env.MIXED_VISUAL_HEARTBEAT_MS || 25000));
const RUN_ONCE = process.env.MIXED_VISUAL_RUN_ONCE === '1';
const MAX_RUN_MS = Number(process.env.MIXED_VISUAL_RUN_ONCE_MAX_MS || 50 * 60 * 1000);
let stopping = false;
let currentJobId = null;
let lastClaimError = null;

const { autoPlanMixedVisualVideo, buildMixedVisualPlan } = await import('../lib/mixed-visual-studio/orchestrator.mjs');
const { adapterForEngine, MIXED_SEGMENT_DIMS, MIXED_SEGMENT_FPS } = await import('../lib/mixed-visual-studio/adapters.mjs');
const { buildMusicPlan } = await import('../lib/motion/direction-engine.js');
const { renderMusicBed } = await import('../lib/motion/audio/music.js');
const { synthesizeLine, getAudioMimeType, getAudioExtension } = await import('../lib/podcastTTS.js');
const { normalizeAudio } = await import('../lib/whiteboard/audio.js');
const { validateRenderedVideo } = await import('../lib/video-validation.mjs');

function log(...args) { console.log('[mixed-visual-worker]', ...args); }

function assertLease(job) {
  if (job.leaseLost) throw new Error('Mixed visual job lease was lost; this worker will not save stale results.');
}

async function registerWorker() {
  const { error } = await supabase.from('mixed_visual_workers').upsert({
    worker_id: WORKER_ID, last_seen_at: new Date().toISOString(),
    current_job_id: currentJobId,
    info: { node: process.version, bun: typeof Bun !== 'undefined' ? Bun.version : null, last_error: lastClaimError },
  });
  if (error) log('worker liveness update failed:', error.message);
}

async function heartbeat(job) {
  const { data, error } = await supabase.rpc('mixed_visual_job_heartbeat', {
    p_job_id: job.id, p_claim_token: job.claim_token,
    p_stage: job.stage || null, p_progress: job.progress ?? null, p_message: job.stage_message || null,
  });
  if (error) throw new Error('Heartbeat failed: ' + error.message);
  if (data !== true) throw new Error('Mixed visual job lease was lost.');
}

async function setStage(job, stage, progress, message) {
  assertLease(job);
  job.stage = stage;
  job.progress = Math.max(0, Math.min(100, Math.round(progress)));
  job.stage_message = String(message || '').slice(0, 300);
  const { data: ownedJob, error } = await supabase.from('mixed_visual_jobs').update({
    stage, progress: job.progress, stage_message: job.stage_message, updated_at: new Date().toISOString(),
  }).eq('id', job.id).eq('claim_token', job.claim_token).eq('status', 'processing').select('id').maybeSingle();
  if (error) throw new Error('Could not update job progress: ' + error.message);
  if (!ownedJob) { job.leaseLost = true; throw new Error('Mixed visual job lease was lost.'); }
  const { error: projectError } = await supabase.from('mixed_visual_projects').update({
    stage, progress: job.progress, stage_message: job.stage_message, updated_at: new Date().toISOString(),
  }).eq('id', job.project_id);
  if (projectError) throw new Error('Could not update project progress: ' + projectError.message);
}

async function failJob(job, error) {
  const message = String(error?.message || error || 'Unknown mixed visual worker error').slice(0, 1800);
  const { data: failedJob, error: failError } = await supabase.from('mixed_visual_jobs').update({
    status: 'failed', stage: 'failed', stage_message: 'Job failed',
    error_message: message, claim_token: null, worker_id: null,
    claimed_at: null, heartbeat_at: null, updated_at: new Date().toISOString(),
  }).eq('id', job.id).eq('claim_token', job.claim_token).select('id').maybeSingle();
  if (failError) log('could not record job failure:', failError.message);
  if (!failedJob) return;
  const projectStatus = job.job_type === 'plan' ? 'queued' : 'failed';
  await supabase.from('mixed_visual_projects').update({
    status: projectStatus, stage: 'failed',
    stage_message: job.job_type === 'plan' ? 'Planning failed — retry from the studio.' : 'Production failed',
    error_message: message, updated_at: new Date().toISOString(),
  }).eq('id', job.project_id);
  log('job failed:', job.id, message);
}

async function loadProject(job) {
  const { data, error } = await supabase.from('mixed_visual_projects').select('*').eq('id', job.project_id).maybeSingle();
  if (error) throw new Error('Project lookup failed: ' + error.message);
  if (!data) throw new Error('Mixed visual project no longer exists.');
  return data;
}

function probeWavDuration(file) {
  const result = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file], { encoding: 'utf8', timeout: 20000 });
  const n = result.status === 0 ? Number.parseFloat(result.stdout.trim()) : NaN;
  if (!Number.isFinite(n) || n <= 0) throw new Error('Narration clip has no readable duration.');
  return n;
}

function ffmpeg(args, cwd, timeoutMs = 600000) {
  return new Promise((resolve, reject) => {
    const child = spawn('ffmpeg', args, { cwd, stdio: 'ignore' });
    let settled = false;
    const timer = setTimeout(() => { child.kill('SIGKILL'); finish(new Error('ffmpeg timed out')); }, timeoutMs);
    timer.unref?.();
    const finish = (error) => { if (settled) return; settled = true; clearTimeout(timer); error ? reject(error) : resolve(); };
    child.once('error', finish);
    child.once('close', (code) => code === 0 ? finish() : finish(new Error('ffmpeg exited with code ' + code)));
  });
}

// ---------------------------------------------------------------------------
// Planning stage: topic (or supplied script) -> multi-engine segment plan.
async function makePlan(job, project) {
  await setStage(job, 'planning', 6, 'Planning the multi-engine segment sequence...');
  const plan = await autoPlanMixedVisualVideo({
    topic: project.topic,
    script: project.script_text || null,
    targetDurationSeconds: project.target_duration_seconds || 40,
  });
  assertLease(job);
  const { error } = await supabase.from('mixed_visual_projects').update({
    title: (plan.topic || project.title).slice(0, 180),
    script_text: plan.script,
    plan: {
      planId: plan.planId, engines: plan.engines, totalDurationSeconds: plan.totalDurationSeconds,
      usedAI: plan.usedAI, llmError: plan.llmError, schemaVersion: plan.schemaVersion,
    },
    segments: plan.segments,
    status: 'plan_ready', stage: 'plan_ready', progress: 100,
    current_segment: 0, total_segments: plan.segments.length,
    stage_message: 'Multi-engine plan ready — review the segments, then render.',
    error_message: null, updated_at: new Date().toISOString(),
  }).eq('id', project.id);
  if (error) throw new Error('Could not save the plan: ' + error.message);
  log('plan ready:', plan.segments.map((s) => s.engine).join(' -> '), 'usedAI:', plan.usedAI);
  return plan;
}

// ---------------------------------------------------------------------------
// Production stage: narration -> per-engine segments -> concat -> music -> validate.
async function produceVideo(job, project, segments) {
  const workDir = await mkdtemp(path.join(tmpdir(), 'sba-mixed-'));
  try {
    // 1. Shared narration timeline: one narration track per segment, measured.
    const narration = {};
    const narrationFiles = [];
    for (let index = 0; index < segments.length; index++) {
      const segment = segments[index];
      if (narration[segment.id]?.file) { narrationFiles.push(narration[segment.id]); continue; }
      await setStage(job, 'narrating', 10 + (index / segments.length) * 20, `Narrating segment ${index + 1}/${segments.length} (${segment.engineLabel})...`);
      let raw = null, lastError = null;
      for (let attempt = 1; attempt <= 3 && !raw; attempt += 1) {
        assertLease(job);
        try { raw = await synthesizeLine(segment.narration, project.voice_id || 'host_a', 'neutral'); }
        catch (error) { lastError = error; if (attempt < 3) await new Promise((r) => setTimeout(r, attempt * 2000)); }
      }
      if (!raw) throw new Error(`Narration failed for segment "${segment.id}" after 3 attempts: ${String(lastError?.message || lastError).slice(0, 200)}`);
      const source = Buffer.isBuffer(raw) ? raw : Buffer.from(raw);
      const normalized = normalizeAudio(source, getAudioMimeType(source));
      const file = path.join(workDir, `narration-${index}.${normalized.mimeType === 'audio/wav' ? 'wav' : getAudioExtension(normalized.buffer)}`);
      await writeFile(file, normalized.buffer);
      const seconds = probeWavDuration(file);
      narration[segment.id] = { file, seconds: Number(seconds.toFixed(3)) };
      narrationFiles.push(narration[segment.id]);
      assertLease(job);
      await supabase.from('mixed_visual_projects').update({
        narration: Object.fromEntries(Object.entries(narration).map(([id, entry]) => [id, { seconds: entry.seconds }])),
        updated_at: new Date().toISOString(),
      }).eq('id', project.id);
    }

    // 2. Render each segment with its engine's production adapter.
    const segmentOutputs = [];
    const finalDurations = [];
    for (let index = 0; index < segments.length; index++) {
      const segment = segments[index];
      const adapter = adapterForEngine(segment.engine);
      if (!adapter) throw new Error(`No production adapter is connected for engine "${segment.engine}".`);
      await setStage(job, 'rendering', 30 + (index / segments.length) * 45,
        `Rendering segment ${index + 1}/${segments.length} with the ${segment.engineLabel} adapter...`);
      await supabase.from('mixed_visual_projects').update({
        current_segment: index + 1, total_segments: segments.length,
        updated_at: new Date().toISOString(),
      }).eq('id', project.id);
      const rendered = await adapter.render({
        segment,
        narrationFile: narration[segment.id].file,
        narrationSeconds: narration[segment.id].seconds,
        workDir,
      });
      segmentOutputs.push(rendered.path);
      finalDurations.push(rendered.seconds);
      log('segment done:', segment.id, segment.engine, `${rendered.seconds.toFixed(1)}s`);
    }

    // 3. Concatenate segments into the storyboard.
    await setStage(job, 'composing', 78, 'Concatenating the engine segments...');
    const listFile = path.join(workDir, 'segments.txt');
    await writeFile(listFile, segmentOutputs.map((f) => `file '${f}'`).join('\n') + '\n');
    const storyboard = path.join(workDir, 'storyboard.mp4');
    await ffmpeg([
      '-y', '-v', 'error', '-f', 'concat', '-safe', '0', '-i', listFile,
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p',
      '-r', String(MIXED_SEGMENT_FPS), storyboard,
    ], workDir, 900000);

    // 4. Shared music bed + narration track across the whole timeline.
    await setStage(job, 'mixing', 84, 'Mixing narration with the shared music bed...');
    const narrationTrack = path.join(workDir, 'narration-all.wav');
    const narrationList = path.join(workDir, 'narration.txt');
    await writeFile(narrationList, narrationFiles.map((n) => `file '${n.file}'`).join('\n') + '\n');
    await ffmpeg([
      '-y', '-v', 'error', '-f', 'concat', '-safe', '0', '-i', narrationList,
      '-c:a', 'pcm_s16le', '-ar', '48000', '-ac', '2', narrationTrack,
    ], workDir, 300000);
    const totalSeconds = Number(finalDurations.reduce((a, b) => a + b, 0).toFixed(3));
    const musicPlan = buildMusicPlan({
      direction: { id: 'mixed-visual', musicKit: 'pulse' },
      scenes: finalDurations.map((d) => ({ durationSeconds: d })),
      seed: 2027,
      totalDuration: totalSeconds,
    });
    const music = renderMusicBed({ musicPlan, totalDuration: totalSeconds, narrationWindows: [], seed: 2027 });
    const musicFile = path.join(workDir, 'music.wav');
    await writeFile(musicFile, music.wav);
    const mixed = path.join(workDir, 'mix.m4a');
    await ffmpeg([
      '-y', '-v', 'error', '-i', narrationTrack, '-stream_loop', '-1', '-i', musicFile,
      '-filter_complex', '[0:a]volume=1.0[narr];[1:a]volume=0.16[music];[narr][music]amix=inputs=2:duration=first:dropout_transition=2:normalize=0,alimiter=limit=0.95[mix]',
      '-map', '[mix]', '-t', String(totalSeconds), '-c:a', 'aac', '-b:a', '192k', mixed,
    ], workDir, 600000);

    // 5. Final mux + validation gate.
    await setStage(job, 'verifying', 90, 'Validating the final multi-engine MP4...');
    const finalPath = path.join(workDir, 'final.mp4');
    await ffmpeg([
      '-y', '-v', 'error', '-i', storyboard, '-i', mixed,
      '-map', '0:v:0', '-map', '1:a:0', '-c:v', 'copy', '-c:a', 'copy',
      '-t', String(totalSeconds), '-movflags', '+faststart', finalPath,
    ], workDir, 600000);
    try {
      await validateRenderedVideo(finalPath, {
        width: MIXED_SEGMENT_DIMS.width, height: MIXED_SEGMENT_DIMS.height,
        fps: MIXED_SEGMENT_FPS,
        expectedDurationSeconds: totalSeconds,
        durationToleranceSeconds: Math.max(1.5, totalSeconds * 0.08),
        requireAudio: true,
        maxBlackRunSeconds: 0.9,
        maxBlackFrameRatio: 0.06,
      });
    } catch (error) {
      throw new Error(`Mixed visual video failed output validation: ${error.message}`);
    }
    const buffer = await readFile(finalPath);
    return { buffer, durationSeconds: totalSeconds };
  } finally {
    await rm(workDir, { recursive: true, force: true }).catch(() => {});
  }
}

async function registerVideo(job, project, rendered, segmentCount) {
  await setStage(job, 'uploading', 95, 'Uploading the video and registering it in the SBA content library...');
  const slug = String(project.title || 'mixed-visual').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'mixed-visual';
  const storagePath = `mixed-visual-studio/${project.id}/${slug}.mp4`;
  const stored = await uploadFinalVideo({ supabase, bucket: 'lesson-videos', storagePath, buffer: rendered.buffer, contentType: 'video/mp4' });

  assertLease(job);
  const metadata = {
    engine: 'mixed-visual-studio', mixed_visual_project_id: project.id, mixed_visual_job_id: job.id,
    title: project.title, caption: '', description: '', hashtags: [],
    video_url: stored.videoUrl, video_storage_path: storagePath, storage_provider: stored.provider,
    durationSeconds: rendered.durationSeconds, orientation: project.orientation, mime: 'video/mp4',
    segmentCount, engines: (project.plan?.engines) || [], rendered_at: new Date().toISOString(),
  };
  let assetId = project.content_asset_id || null;
  if (!assetId) {
    const { data: existingAsset, error } = await supabase.from('content_assets').select('id')
      .contains('metadata', { mixed_visual_project_id: project.id }).limit(1).maybeSingle();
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
      asset_type: 'creator_video', format: 'video', title: project.title, body: '', metadata, status: 'draft',
    }).select('id').single();
    if (error) throw new Error('Content asset insert failed: ' + error.message);
    assetId = data.id;
  }
  assertLease(job);
  const mediaPayload = {
    content_asset_id: assetId, media_type: 'video', role: 'primary', position: 0,
    url: stored.videoUrl, storage_path: storagePath, mime_type: 'video/mp4',
    width: MIXED_SEGMENT_DIMS.width, height: MIXED_SEGMENT_DIMS.height,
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
  const { error: projectError } = await supabase.from('mixed_visual_projects').update({
    status: 'ready', stage: 'done', progress: 100, stage_message: 'Mixed-engine video is ready.',
    video_url: stored.videoUrl, video_storage_path: storagePath, storage_provider: stored.provider,
    video_size_bytes: rendered.buffer.length, duration_seconds: rendered.durationSeconds,
    content_asset_id: assetId, media_file_id: mediaId, error_message: null,
    updated_at: new Date().toISOString(),
  }).eq('id', project.id);
  if (projectError) throw new Error('Could not mark project ready: ' + projectError.message);
  return { assetId, mediaId, videoUrl: stored.videoUrl, storagePath };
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
      let segments = project.segments;
      if (!Array.isArray(segments) || segments.length < 2) {
        // A render request without a stored plan: plan it now.
        const plan = await makePlan(job, { ...project, plan: null });
        segments = plan.segments;
        project = await loadProject(job);
      }
      await supabase.from('mixed_visual_projects').update({
        status: 'rendering', stage: 'rendering', updated_at: new Date().toISOString(),
      }).eq('id', project.id);
      const rendered = await produceVideo(job, project, segments);
      const saved = await registerVideo(job, project, rendered, segments.length);
      log('render complete:', saved.videoUrl);
    } else {
      throw new Error('Unsupported mixed visual job type: ' + job.job_type);
    }
    assertLease(job);
    const { data: completedJob, error: completeError } = await supabase.from('mixed_visual_jobs').update({
      status: 'completed', stage: 'done', progress: 100, stage_message: 'Completed',
      result: { completedAt: new Date().toISOString() }, completed_at: new Date().toISOString(),
      claim_token: null, worker_id: null, claimed_at: null, heartbeat_at: null,
      updated_at: new Date().toISOString(),
    }).eq('id', job.id).eq('claim_token', job.claim_token).select('id').maybeSingle();
    if (completeError) throw new Error('Could not mark job completed: ' + completeError.message);
    if (!completedJob) throw new Error('Mixed visual job lease was lost before completion could be recorded.');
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
  const { data, error } = await supabase.rpc('claim_mixed_visual_job', { p_worker_id: WORKER_ID });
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
    console.error('[mixed-visual-worker] exiting non-zero because the queue claim failed:', lastClaimError);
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
