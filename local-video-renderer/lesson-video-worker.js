#!/usr/bin/env bun
// local-video-renderer/lesson-video-worker.js
//
// Lesson Video Engine durable worker. Follows the repo's canonical
// whiteboard-worker contract: the API route only inserts a job row; this
// process claims it atomically (claim_lesson_video_job RPC), heartbeats
// the lease, runs ALL slow work (research + planning LLM calls, TTS,
// render, upload) outside the serverless ceiling, and saves the finished
// MP4 idempotently into content_assets/media_files keyed by
// metadata.lesson_video_job_id.
//
// Stages (worker-written; the admin UI only reads them):
//   queued → researching → planning → narrating → timeline →
//   rendering → uploading → ready | failed

import 'dotenv/config';
import { createClient } from '@supabase/supabase-js';
import { hostname } from 'node:os';
import { randomUUID } from 'node:crypto';
import { mkdir, rm, stat, writeFile, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';

import { planLesson, estimatePlanDurationSeconds } from '../lib/lesson-video/pipeline.js';
import { normalizeLessonProject, lessonAspectSize } from '../lib/lesson-video/schema.js';
import { synthesizeLine } from '../lib/podcastTTS.js';
import { normalizeAudio, withRetry } from '../lib/whiteboard/audio.js';
import { uploadFinalVideo, uploadStoredAsset } from '../lib/storage/videoStorage.js';

const execFileP = promisify(execFile);

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!SUPABASE_URL || !SERVICE_ROLE_KEY) {
  console.error('[lesson-video-worker] Supabase URL and service-role key are required.');
  process.exit(1);
}
const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const REPO_ROOT = process.cwd();
const WORKER_ID = `${hostname()}-lesson-video-${process.pid}-${randomUUID().slice(0, 8)}`;
const POLL_MS = Math.max(5000, Number(process.env.LESSON_VIDEO_WORKER_POLL_MS || 15000));
const HEARTBEAT_MS = Math.max(10000, Number(process.env.LESSON_VIDEO_WORKER_HEARTBEAT_MS || 30000));
const RUN_ONCE = process.env.LESSON_VIDEO_RUN_ONCE === '1';
const MAX_RUN_MS = Number(process.env.LESSON_VIDEO_RUN_ONCE_MAX_MS || 45 * 60 * 1000);
const AUDIO_BUCKET = 'lesson-video-assets';
const VIDEO_BUCKET = 'lesson-videos';
const RENDER_TIMEOUT_MS = Number(process.env.LESSON_VIDEO_RENDER_TIMEOUT_MS || 30 * 60 * 1000);
const MAX_VIDEO_BYTES = Number(process.env.LESSON_VIDEO_MAX_VIDEO_BYTES || 44 * 1024 * 1024);

const STAGES = ['queued', 'researching', 'planning', 'narrating', 'timeline', 'rendering', 'uploading', 'ready'];
const STARTED_AT = Date.now();
let stopping = false;
let currentJobId = null;

const EMOTION_BY_TYPE = {
  title: 'neutral', hook: 'curious', statement: 'emphatic', diagram: 'neutral',
  process: 'neutral', compare: 'serious', equation: 'neutral', character: 'playful',
  stat: 'excited', map: 'neutral', recap: 'calm', outro: 'playful',
};
const LEAD_IN_SECONDS = 0.25;
const TAIL_PAD_SECONDS = 0.6;

function log(jobId, ...args) { console.log(`[lesson-video-worker${jobId ? `:${jobId}` : ''}]`, ...args); }

async function setStage(jobId, claimToken, stage, stageMessage) {
  const { error } = await supabase
    .from('lesson_video_jobs')
    .update({ stage, stage_message: stageMessage || null, stage_updated_at: new Date().toISOString() })
    .eq('id', jobId)
    .eq('claim_token', claimToken);
  if (error) log(jobId, 'setStage failed:', error.message);
}

async function failJob(jobId, claimToken, message) {
  log(jobId, 'FAILED:', message);
  await supabase
    .from('lesson_video_jobs')
    .update({
      status: 'failed',
      error_message: String(message).slice(0, 2000),
      stage: 'failed',
      stage_message: String(message).slice(0, 200),
      stage_updated_at: new Date().toISOString(),
    })
    .eq('id', jobId)
    .eq('claim_token', claimToken)
    .catch(() => {});
}

async function claimJob() {
  const { data, error } = await supabase.rpc('claim_lesson_video_job', { p_worker_id: WORKER_ID });
  if (error) { console.warn('[lesson-video-worker] claim error:', error.message); return null; }
  return data && data.length ? data[0] : null;
}

async function heartbeat(jobId, claimToken) {
  await supabase
    .from('lesson_video_jobs')
    .update({ heartbeat_at: new Date().toISOString() })
    .eq('id', jobId)
    .eq('claim_token', claimToken)
    .catch(() => {});
}

async function registerWorker() {
  await supabase
    .from('lesson_video_workers')
    .upsert({
      worker_id: WORKER_ID, hostname: hostname(), pid: process.pid,
      last_seen_at: new Date().toISOString(), current_job_id: currentJobId,
    }, { onConflict: 'worker_id' })
    .catch(() => {});
}

async function probeDurationSeconds(file) {
  try {
    const { stdout } = await execFileP('ffprobe', [
      '-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', file,
    ]);
    const d = parseFloat(stdout);
    if (Number.isFinite(d) && d > 0) return d;
  } catch {}
  try {
    const buf = await readFile(file);
    if (buf.length > 44 && buf.slice(0, 4).toString() === 'RIFF') {
      const byteRate = buf.readUInt32LE(28) || 1;
      return (buf.length - 44) / byteRate;
    }
  } catch {}
  return null;
}

async function runFfmpeg(args, timeoutMs = 120000) {
  await execFileP('ffmpeg', args, { timeout: timeoutMs, maxBuffer: 1024 * 1024 * 16 });
}

// ---- Stage: research + plan (modules A–D) ------------------------------
async function planForJob(job) {
  const input = {
    topic: job.topic,
    subject: job.subject || undefined,
    audience: job.audience || 'secondary school students',
    durationSeconds: Number(job.duration_seconds || 120),
    aspect: job.aspect || '16:9',
    style: job.style || 'explainer',
    knowledgeAssetId: job.knowledge_asset_id || undefined,
  };
  if (job.knowledge_asset_id) {
    const { data: ka } = await supabase.from('knowledge_assets').select('*').eq('id', job.knowledge_asset_id).maybeSingle();
    if (ka) input.knowledgeAsset = ka;
  }
  await setStage(job.id, job.claim_token, 'researching', 'Researching the topic');
  const planned = await planLesson(input);
  await setStage(job.id, job.claim_token, 'planning', `Planned ${planned.project.scenes.length} scenes via ${planned.providers.plan}`);
  log(job.id, 'plan providers:', planned.providers);
  return planned;
}

// ---- Stage: narration ---------------------------------------------------
function wavBufferDurationSeconds(buf) {
  // RIFF header walk (the whiteboard timeline contract: measured audio
  // wins over estimates).
  if (buf && buf.length > 44 && buf.slice(0, 4).toString() === 'RIFF') {
    const byteRate = buf.readUInt32LE(28) || 48000;
    return (buf.length - 44) / byteRate;
  }
  if (buf && buf.length) return buf.length / 24000; // Gemini PCM16 24kHz mono ~128 bytes/s? conservative mp3 est
  return null;
}

async function narrateScenes(job, project) {
  const jobId = job.id;
  const audioFiles = [];
  const measured = [];
  for (let i = 0; i < project.scenes.length; i += 1) {
    const scene = project.scenes[i];
    if (!scene.narration || !scene.narration.trim()) {
      audioFiles.push(null);
      continue;
    }
    const emotion = EMOTION_BY_TYPE[scene.type] || 'neutral';
    let buffer = null;
    try {
      buffer = await withRetry(() => synthesizeLine(scene.narration, 'host_a', emotion), { attempts: 3 });
    } catch (e) {
      log(jobId, `scene ${i + 1} TTS failed after retries:`, e.message);
    }
    if (!buffer || !buffer.length) { audioFiles.push(null); measured[i] = null; continue; }
    const normalized = normalizeAudio(buffer);
    measured[i] = wavBufferDurationSeconds(normalized);
    const ext = (normalized.mimeType || buffer.mimeType || '').includes('mpeg') ? 'mp3' : 'wav';
    const storagePath = `audio/lesson-video/${jobId}/scene-${String(i + 1).padStart(2, '0')}.${ext}`;
    try {
      const uploaded = await uploadStoredAsset({
        supabase, bucket: AUDIO_BUCKET, storagePath,
        buffer: normalized, contentType: normalized.mimeType || 'audio/wav',
      });
      audioFiles.push({ storagePath, url: uploaded.url, ext });
    } catch (e) {
      log(jobId, `scene ${i + 1} upload failed (keeping local only):`, e.message);
      audioFiles.push({ storagePath, url: null, ext });
    }
  }
  return { audioFiles, measured };
}

// ---- Stage: timeline ----------------------------------------------------
function buildTimeline(project, audioFiles, measured) {
  const scenes = [];
  let cursor = 0;
  project.scenes.forEach((scene, i) => {
    const audio = audioFiles[i];
    const narrationSeconds = measured[i] ?? Math.max(2.5, (scene.narration.split(/\s+/).length || 8) / 2.5);
    const duration = LEAD_IN_SECONDS + narrationSeconds + TAIL_PAD_SECONDS;
    scenes.push({
      sceneIndex: i, id: scene.id, type: scene.type,
      startSeconds: Math.round(cursor * 100) / 100,
      durationSeconds: Math.round(duration * 100) / 100,
      audioFile: audio ? audio.storagePath : null,
      audioExt: audio ? audio.ext : null,
      audioUrl: audio ? audio.url : null,
    });
    cursor += duration;
  });
  return { fps: 30, totalDurationSeconds: Math.round(cursor * 100) / 100, scenes };
}

// ---- Stage: render ------------------------------------------------------
async function renderVideo(job, project, timeline, audioFiles, workDir) {
  const jobId = job.id;
  const publicDir = path.join(workDir, 'public');
  const narrationDir = path.join(publicDir, 'narration');
  await mkdir(narrationDir, { recursive: true });

  // Materialize narration locally (download or regenerate is not needed —
  // we still have buffers? No: upload path is remote; re-download).
  const localAudio = [];
  for (let i = 0; i < audioFiles.length; i += 1) {
    const audio = audioFiles[i];
    if (!audio) { localAudio.push(null); continue; }
    const local = path.join(narrationDir, `scene-${String(i + 1).padStart(2, '0')}.${audio.ext}`);
    try {
      const { data: res } = await fetch(audio.url, { method: 'GET' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const bytes = Buffer.from(await res.arrayBuffer());
      await writeFile(local, bytes);
    } catch {
      // Remote fetch failed — synthesize is expensive; try signed download.
      try {
        const { data } = await supabase.storage.from(AUDIO_BUCKET).download(audio.storagePath);
        await writeFile(local, Buffer.from(await data.arrayBuffer()));
      } catch (e) {
        log(jobId, `narration ${i + 1} could not be fetched:`, e.message);
        await writeFile(local, Buffer.alloc(0));
      }
    }
    localAudio.push(local);
  }

  // Padded narration clips → concat → narration.wav
  const paddedClips = [];
  for (let i = 0; i < localAudio.length; i += 1) {
    const local = localAudio[i];
    const scene = timeline.scenes[i];
    const out = path.join(narrationDir, `padded-${String(i + 1).padStart(2, '0')}.wav`);
    if (!local) {
      // Silent scene: exact scene length so the video clock still matches.
      await runFfmpeg(['-f', 'lavfi', '-i', `anullsrc=r=48000:cl=stereo`, '-t', String(scene.durationSeconds), '-c:a', 'pcm_s16le', out]);
    } else {
      await runFfmpeg([
        '-i', local,
        '-af', `adelay=${Math.round(LEAD_IN_SECONDS * 1000)}|${Math.round(LEAD_IN_SECONDS * 1000)},apad=pad_dur=${TAIL_PAD_SECONDS},aresample=48000`,
        '-ac', '2', '-c:a', 'pcm_s16le', out,
      ]);
    }
    paddedClips.push(out);
  }
  const concatList = path.join(workDir, 'concat.txt');
  await writeFile(concatList, paddedClips.map((f) => `file '${f}'`).join('\n') + '\n');
  const narrationWav = path.join(workDir, 'narration.wav');
  await runFfmpeg(['-f', 'concat', '-safe', '0', '-i', concatList, '-c:a', 'pcm_s16le', narrationWav]);

  // Optional procedural music bed (best-effort; degrades to narration only).
  let finalAudioWav = narrationWav;
  try {
    const { renderMusicBed } = await import('../lib/motion/audio/music.js');
    const narrationWindows = timeline.scenes.map((s) => [s.startSeconds, s.startSeconds + s.durationSeconds]);
    const musicPlan = { style: job.style || 'explainer', intensity: 'calm' };
    const musicBuffer = await renderMusicBed({ musicPlan, totalDuration: timeline.totalDurationSeconds, narrationWindows, seed: 7 });
    if (musicBuffer && musicBuffer.length) {
      const musicWav = path.join(workDir, 'music.wav');
      await writeFile(musicWav, musicBuffer);
      const mixed = path.join(workDir, 'mixed.wav');
      await runFfmpeg([
        '-i', narrationWav, '-i', musicWav,
        '-filter_complex',
        '[0:a]volume=1.0[narr];[1:a]volume=0.18[music];[narr][music]amix=inputs=2:duration=first:dropout_transition=2,alimiter=limit=0.9,aresample=48000[a]',
        '-map', '[a]', '-c:a', 'pcm_s16le', mixed,
      ]);
      finalAudioWav = mixed;
      log(jobId, 'music bed mixed under narration');
    }
  } catch (e) {
    log(jobId, 'music bed skipped:', e.message);
  }

  // Render the video (no per-scene audio; the mixed track is muxed below).
  const { bundle } = await import('@remotion/bundler');
  const { renderMedia, selectComposition } = await import('@remotion/renderer');
  const serveUrl = await bundle({
    entryPoint: path.resolve(REPO_ROOT, 'remotion/index.js'),
    publicDir,
    onProgress: () => {},
  });
  const size = lessonAspectSize(project.aspect || '16:9');
  const inputProps = {
    project: { ...project, scenes: project.scenes },
    timeline: { ...timeline, scenes: timeline.scenes.map((s) => ({ ...s, audioUrl: null })) },
  };
  const composition = await selectComposition({
    serveUrl, id: 'SBALessonVideo', inputProps,
    chromiumOptions: { gl: 'swangle' },
  });
  const silentMp4 = path.join(workDir, 'silent.mp4');
  await renderMedia({
    serveUrl, composition, inputProps, codec: 'h264',
    outputLocation: silentMp4,
    chromiumOptions: { gl: 'swangle' },
  });

  // Mux + loudness-normalized master.
  const master = path.join(workDir, 'master.mp4');
  await runFfmpeg([
    '-i', silentMp4, '-i', finalAudioWav,
    '-filter_complex', '[1:a]loudnorm=I=-16:TP=-1.5:LRA=11[a]',
    '-map', '0:v', '-map', '[a]',
    '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-shortest', '-movflags', '+faststart',
    master,
  ]);

  // Storage budget: re-encode only if oversized.
  let out = master;
  const bytes = (await stat(master)).size;
  if (bytes > MAX_VIDEO_BYTES) {
    log(jobId, `master ${(bytes / 1048576).toFixed(1)} MiB over budget — re-encoding`);
    const small = path.join(workDir, 'final.mp4');
    await runFfmpeg([
      '-i', master,
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '26', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-b:a', '96k', '-movflags', '+faststart', small,
    ]);
    out = small;
    const finalBytes = (await stat(small)).size;
    if (finalBytes > MAX_VIDEO_BYTES) {
      throw new Error(`rendered video is ${(finalBytes / 1048576).toFixed(1)} MiB, over the ${(MAX_VIDEO_BYTES / 1048576).toFixed(0)} MiB storage budget`);
    }
  }
  return out;
}

// ---- Stage: save to infrastructure --------------------------------------
function slugify(text) {
  return String(text || 'lesson').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'lesson';
}

async function saveToInfrastructure(job, project, timeline, outMp4) {
  const jobId = job.id;
  await setStage(jobId, job.claim_token, 'uploading', 'Uploading video');
  const buffer = await readFile(outMp4);
  const storagePath = `lesson-video/${jobId}/${slugify(project.title)}.mp4`;
  const uploaded = await uploadFinalVideo({
    supabase, bucket: VIDEO_BUCKET, storagePath, buffer, contentType: 'video/mp4',
  });

  const { data: contentAsset, error: caError } = await supabase
    .from('content_assets')
    .select('id')
    .eq('asset_type', 'creator_video')
    .eq('metadata->>lesson_video_job_id', jobId)
    .maybeSingle();
  let contentAssetId = contentAsset?.id || null;
  if (!contentAssetId) {
    const { data: created, error } = await supabase
      .from('content_assets')
      .insert({
        knowledge_asset_id: job.knowledge_asset_id,
        asset_type: 'creator_video',
        platform: null,
        format: 'video',
        title: project.title || job.topic,
        body: project.scenes.map((s) => s.narration).filter(Boolean).join('\n\n').slice(0, 5000),
        metadata: {
          lesson_video_job_id: jobId,
          engine: 'lesson-video-v1',
          subject: project.subject,
          scene_count: project.scenes.length,
          providers: job.providers || {},
          whiteboard_script: job.manifest?.whiteboardScript || null,
        },
        status: 'draft',
        generated_by: 'lesson-video-engine',
      })
      .select('id')
      .single();
    if (error) throw new Error(`content_assets insert failed: ${error.message}`);
    contentAssetId = created.id;
  }

  const { data: mediaFile, error: mfError } = await supabase
    .from('media_files')
    .upsert({
      content_asset_id: contentAssetId,
      media_type: 'video',
      role: 'primary',
      position: 0,
      url: uploaded.videoUrl || uploaded.url,
      storage_path: storagePath,
      mime_type: 'video/mp4',
      file_size_bytes: buffer.length,
      duration_seconds: timeline.totalDurationSeconds,
      source: 'render',
    }, { onConflict: 'content_asset_id,role,position' })
    .select('id')
    .single();
  if (mfError) throw new Error(`media_files upsert failed: ${mfError.message}`);

  const { error } = await supabase
    .from('lesson_video_jobs')
    .update({
      status: 'ready',
      stage: 'ready',
      stage_message: 'Finished',
      video_url: uploaded.videoUrl || uploaded.url,
      storage_path: storagePath,
      storage_provider: uploaded.provider || null,
      content_asset_id: contentAssetId,
      media_file_id: mediaFile?.id || null,
      stage_updated_at: new Date().toISOString(),
    })
    .eq('id', jobId)
    .eq('claim_token', job.claim_token);
  if (error) throw new Error(`final job update failed: ${error.message}`);
  log(jobId, 'saved:', uploaded.videoUrl || uploaded.url);
}

// ---- Job runner ----------------------------------------------------------
async function runJob(job) {
  const jobId = job.id;
  currentJobId = jobId;
  log(jobId, 'claimed; resuming at stage:', job.stage || 'queued');
  const heartbeatTimer = setInterval(() => heartbeat(jobId, job.claim_token).catch(() => {}), HEARTBEAT_MS);
  const workDir = path.join(tmpdir(), `lesson-video-${jobId}`);
  try {
    await mkdir(workDir, { recursive: true });

    let project = job.project ? normalizeLessonProject(job.project) : null;
    let topicModel = job.topic_model || null;
    let manifest = job.manifest || null;
    let audioFiles = job.audio_files || null;
    let timeline = job.timeline || null;

    if (!project) {
      const planned = await planForJob(job);
      project = planned.project;
      topicModel = planned.topicModel;
      manifest = planned.manifest;
      const { error } = await supabase
        .from('lesson_video_jobs')
        .update({
          project, topic_model: topicModel, manifest,
          providers: planned.providers,
          estimated_duration_seconds: estimatePlanDurationSeconds(project),
        })
        .eq('id', jobId).eq('claim_token', job.claim_token);
      if (error) log(jobId, 'plan persist warning:', error.message);
    }

    let measured = null;
    if (!audioFiles) {
      await setStage(jobId, job.claim_token, 'narrating', `Narrating ${project.scenes.length} scenes`);
      const narrated = await narrateScenes(job, project);
      audioFiles = narrated.audioFiles;
      measured = narrated.measured;
      await supabase.from('lesson_video_jobs')
        .update({ audio_files: audioFiles })
        .eq('id', jobId).eq('claim_token', job.claim_token);
    }

    if (!timeline) {
      await setStage(jobId, job.claim_token, 'timeline', 'Building the timeline from measured narration');
      timeline = buildTimeline(project, audioFiles, measured || audioFiles.map(() => null));
      await supabase.from('lesson_video_jobs')
        .update({ timeline })
        .eq('id', jobId).eq('claim_token', job.claim_token);
    }

    await setStage(jobId, job.claim_token, 'rendering', 'Rendering video');
    const outMp4 = await renderVideo(job, project, timeline, audioFiles, workDir);
    await saveToInfrastructure(job, project, timeline, outMp4);
    log(jobId, 'done');
  } catch (e) {
    await failJob(jobId, job.claim_token, e.message || String(e));
  } finally {
    clearInterval(heartbeatTimer);
    currentJobId = null;
    await rm(workDir, { recursive: true, force: true }).catch(() => {});
  }
}

// ---- Main loop ------------------------------------------------------------
async function main() {
  log('worker online', WORKER_ID);
  await registerWorker();
  while (!stopping) {
    if (RUN_ONCE && Date.now() - STARTED_AT > MAX_RUN_MS) { log('RUN_ONCE max runtime reached'); break; }
    let job = null;
    try { job = await claimJob(); } catch (e) { console.warn('claim failed:', e.message); }
    if (job) {
      await runJob(job);
      await registerWorker();
      continue;
    }
    await new Promise((r) => setTimeout(r, POLL_MS));
    await registerWorker();
  }
  log('worker exiting');
}

process.on('SIGTERM', () => { stopping = true; });
process.on('SIGINT', () => { stopping = true; });
main().catch((e) => { console.error(e); process.exit(1); });
