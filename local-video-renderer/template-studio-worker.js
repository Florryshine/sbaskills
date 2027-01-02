#!/usr/bin/env node
// Dedicated worker for the original upstream HyperFrames/Three.js Template Studio renderers.
// The admin API only enqueues. This process owns rendering, storage and Social Engine registration.
//
// Two modes:
//   mode 'spec'  — the original single-clip render from a hand-edited spec.
//   mode 'topic' — genuine topic-to-video production: plan a script + storyboard,
//                  narrate each scene, render one template clip per scene, extend
//                  each clip to its narration, concat, mix narration + music,
//                  validate the MP4 and register it in the SBA library.
import 'dotenv/config';
import { createClient } from '@supabase/supabase-js';
import { hostname } from 'node:os';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { execFile, spawnSync } from 'node:child_process';
import { promisify } from 'node:util';
import { buildUpstreamTemplate, cleanupUpstreamTemplateBuild } from '../lib/template-studio/upstream-runtime.mjs';
import { planTemplateVideoWithScript } from '../lib/template-studio/topic-planner.mjs';
import { assembleTopicVideo, mediaDuration } from '../lib/template-studio/topic-video.mjs';
import { buildMusicPlan } from '../lib/motion/direction-engine.js';
import { renderMusicBed } from '../lib/motion/audio/music.js';
import { synthesizeLine, getAudioExtension } from '../lib/podcastTTS.js';
import { uploadFinalVideo } from '../lib/storage/videoStorage.js';

const execFileAsync = promisify(execFile);
const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!SUPABASE_URL || !SERVICE_ROLE_KEY) throw new Error('NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required.');
const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { autoRefreshToken: false, persistSession: false } });
const WORKER_ID = `${hostname()}-template-studio-${process.pid}-${randomUUID().slice(0,8)}`;
const HEARTBEAT_MS = Math.max(10000, Number(process.env.TEMPLATE_STUDIO_HEARTBEAT_MS || 30000));
const RUN_ONCE = process.env.TEMPLATE_STUDIO_RUN_ONCE === '1';
const RUN_ONCE_MAX_MS = Number(process.env.TEMPLATE_STUDIO_RUN_ONCE_MAX_MS || 40 * 60 * 1000);
let stopping = false;

function slugify(value) {
  return String(value || 'template-video').toLowerCase().normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 72) || 'template-video';
}
function assertLease(job) {
  if (job.leaseLost) throw new Error('Template render job lease was lost.');
}
async function stage(job, value, message) {
  const { data, error } = await supabase.from('template_render_jobs').update({
    status: value === 'uploading' ? 'uploading' : 'rendering',
    stage: value, stage_message: message, stage_updated_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  }).eq('id', job.id).eq('claim_token', job.claim_token).select('id').maybeSingle();
  if (error) throw new Error(`Could not update render stage: ${error.message}`);
  if (!data) throw new Error('Template render job lease was lost.');
}
async function heartbeat(job) {
  const { data, error } = await supabase.from('template_render_jobs').update({
    heartbeat_at: new Date().toISOString(), updated_at: new Date().toISOString(),
  }).eq('id', job.id).eq('claim_token', job.claim_token)
    .in('status', ['rendering','uploading']).select('id').maybeSingle();
  if (error) throw new Error(`Template render heartbeat failed: ${error.message}`);
  if (!data) throw new Error('Template render job lease was lost.');
}
async function videoDuration(file) {
  const { stdout } = await execFileAsync(process.env.FFPROBE_BIN || 'ffprobe', [
    '-v','error','-show_entries','format=duration','-of','default=noprint_wrappers=1:nokey=1',file,
  ], { timeout: 30000, maxBuffer: 1024 * 1024 });
  const duration = Number(stdout.trim());
  if (!Number.isFinite(duration) || duration <= 0) throw new Error('Rendered MP4 has no readable duration.');
  return duration;
}
async function registerOutput(job, buffer, stored, duration) {
  if (!job.knowledge_asset_id) throw new Error('Render job has no Knowledge Asset; refusing to create an unlinked Social Engine asset.');
  const metadata = {
    template_render_job_id: job.id, template_id: job.template_id, title: job.title,
    engine: 'upstream-hyperframes', renderer: 'claude-animation-skills',
    mime: 'video/mp4', video_url: stored.videoUrl, video_storage_path: stored.storagePath,
    storage_provider: stored.provider, durationSeconds: duration,
    file_size_bytes: buffer.length, rendered_at: new Date().toISOString(),
  };
  let assetId = job.content_asset_id || null;
  if (!assetId) {
    const { data, error } = await supabase.from('content_assets').select('id')
      .contains('metadata', { template_render_job_id: job.id }).limit(1).maybeSingle();
    if (error) throw new Error(`Content Asset recovery lookup failed: ${error.message}`);
    assetId = data?.id || null;
  }
  if (assetId) {
    const { error } = await supabase.from('content_assets').update({
      title: job.title, body: `${job.title} — original ${job.template_id} animation by Shiney Brain Academy.`,
      metadata, asset_type: 'creator_video', format: 'video', status: 'draft',
    }).eq('id', assetId);
    if (error) throw new Error(`Content Asset update failed: ${error.message}`);
  } else {
    const { data, error } = await supabase.from('content_assets').insert({
      knowledge_asset_id: job.knowledge_asset_id, asset_type: 'creator_video', format: 'video',
      title: job.title, body: `${job.title} — original ${job.template_id} animation by Shiney Brain Academy.`,
      status: 'draft', metadata,
    }).select('id').single();
    if (error) throw new Error(`Content Asset insert failed: ${error.message}`);
    assetId = data.id;
  }
  const { error: linkError } = await supabase.from('template_render_jobs').update({
    content_asset_id: assetId, video_url: stored.videoUrl, storage_path: stored.storagePath,
    file_size_bytes: buffer.length, duration_seconds: duration,
    stage: 'registering', stage_message: 'Registering the finished video in the SBA library.',
    stage_updated_at: new Date().toISOString(), updated_at: new Date().toISOString(),
  }).eq('id', job.id).eq('claim_token', job.claim_token);
  if (linkError) throw new Error(`Could not link Content Asset to render job: ${linkError.message}`);

  const mediaPayload = {
    content_asset_id: assetId, media_type: 'video', role: 'primary', position: 0,
    url: stored.videoUrl, storage_path: stored.storagePath, mime_type: 'video/mp4',
    file_size_bytes: buffer.length, duration_seconds: duration, source: 'render', alt_text: job.title,
  };
  let mediaId = job.media_file_id || null;
  if (!mediaId) {
    const { data, error } = await supabase.from('media_files').select('id')
      .eq('content_asset_id', assetId).eq('media_type','video').eq('role','primary').maybeSingle();
    if (error) throw new Error(`Media recovery lookup failed: ${error.message}`);
    mediaId = data?.id || null;
  }
  if (mediaId) {
    const { error } = await supabase.from('media_files').update(mediaPayload).eq('id', mediaId);
    if (error) throw new Error(`Media file update failed: ${error.message}`);
  } else {
    const { data, error } = await supabase.from('media_files').insert(mediaPayload).select('id').single();
    if (error) throw new Error(`Media file insert failed: ${error.message}`);
    mediaId = data.id;
  }
  const { data: completed, error: completeError } = await supabase.from('template_render_jobs').update({
    status: 'ready', stage: 'completed', stage_message: 'Original renderer produced an MP4; video is ready.',
    stage_updated_at: new Date().toISOString(), video_url: stored.videoUrl, storage_path: stored.storagePath,
    file_size_bytes: buffer.length, duration_seconds: duration, content_asset_id: assetId,
    media_file_id: mediaId, error_message: null, claim_token: null, worker_id: null,
    claimed_at: null, heartbeat_at: null, updated_at: new Date().toISOString(),
  }).eq('id', job.id).eq('claim_token', job.claim_token).select('id').maybeSingle();
  if (completeError) throw new Error(`Could not complete render job: ${completeError.message}`);
  if (!completed) throw new Error('Template render lease was lost before completion.');
}
async function fail(job, error) {
  const { error: updateError } = await supabase.from('template_render_jobs').update({
    status: 'failed', stage: 'failed', stage_message: 'Renderer failed.',
    stage_updated_at: new Date().toISOString(), error_message: String(error).slice(0, 1800),
    claim_token: null, worker_id: null, claimed_at: null, heartbeat_at: null,
    updated_at: new Date().toISOString(),
  }).eq('id', job.id).eq('claim_token', job.claim_token);
  if (updateError) console.error('[template-studio-worker] Could not save failure:', updateError.message);
}
// ---------------------------------------------------------------------------
// Topic-to-video production (mode 'topic').
function wavSeconds(file) {
  const result = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file], { encoding: 'utf8', timeout: 20000 });
  const n = result.status === 0 ? Number.parseFloat(result.stdout.trim()) : NaN;
  if (!Number.isFinite(n) || n <= 0) throw new Error('Narration clip has no readable duration.');
  return n;
}

async function renderTopicJob(job) {
  const workDir = await mkdtemp(path.join(tmpdir(), 'sba-template-topic-'));
  try {
    // 1. Plan: script + storyboard with per-scene template specs.
    await stage(job, 'planning', 'Planning the script, storyboard and per-scene template specs...');
    const plan = await planTemplateVideoWithScript({
      topic: job.topic || job.title,
      templateId: job.template_id,
      targetDurationSeconds: job.target_duration_seconds || 30,
      script: job.spec?.script || null,
      sourceMaterial: '',
    });
    if (!plan.scenes?.length) throw new Error('The topic planner produced no scenes.');
    const { error: planError } = await supabase.from('template_render_jobs').update({
      title: (plan.topic || job.title).slice(0, 180),
      plan: { script: plan.script, usedAI: plan.usedAI, llmError: plan.llmError, plannedTotalSeconds: plan.plannedTotalSeconds, templateName: plan.templateName },
      total_scenes: plan.scenes.length,
      stage_updated_at: new Date().toISOString(),
    }).eq('id', job.id).eq('claim_token', job.claim_token);
    if (planError) throw new Error(`Could not save the plan: ${planError.message}`);
    console.log(`[template-studio-worker] plan ready: ${plan.scenes.length} scenes (${plan.usedAI ? 'AI script' : 'fallback script'})`);

    // 2. Narration: TTS per scene, measured so clips are extended to match.
    const narrationFiles = [];
    for (let index = 0; index < plan.scenes.length; index++) {
      const scene = plan.scenes[index];
      await stage(job, 'narrating', `Narrating scene ${index + 1}/${plan.scenes.length}: "${scene.heading}"`);
      let raw = null, lastError = null;
      for (let attempt = 1; attempt <= 3 && !raw; attempt += 1) {
        try { raw = await synthesizeLine(scene.narration, job.voice_id || 'host_a', 'neutral'); }
        catch (error) { lastError = error; if (attempt < 3) await new Promise((r) => setTimeout(r, attempt * 2000)); }
      }
      if (!raw) throw new Error(`Narration failed for scene ${index + 1} after 3 attempts: ${String(lastError?.message || lastError).slice(0, 200)}`);
      const source = path.join(workDir, `narration-${index}.${getAudioExtension(raw)}`);
      const wav = path.join(workDir, `narration-${index}.wav`);
      await writeFile(source, raw);
      await execFileAsync('ffmpeg', ['-y', '-v', 'error', '-i', source, '-ar', '48000', '-ac', '2', '-c:a', 'pcm_s16le', wav], { timeout: 120000 });
      narrationFiles.push({ path: wav, seconds: wavSeconds(wav) });
    }

    // 3. Music bed sized to the measured narration timeline.
    await stage(job, 'music', 'Composing the music bed...');
    const sceneDurations = plan.scenes.map((scene, index) => ({ durationSeconds: narrationFiles[index].seconds }));
    const musicPlan = buildMusicPlan({
      direction: { id: 'template-studio', musicKit: 'pulse' },
      scenes: sceneDurations,
      seed: 2027,
      totalDuration: sceneDurations.reduce((a, s) => a + s.durationSeconds, 0),
    });
    const music = renderMusicBed({
      musicPlan,
      totalDuration: sceneDurations.reduce((a, s) => a + s.durationSeconds, 0),
      narrationWindows: [],
      seed: 2027,
    });

    // 4. Render + assemble: one original template clip per scene.
    const builds = [];
    const clipRenderer = async (scene) => {
      const build = await buildUpstreamTemplate({ templateId: job.template_id, spec: scene.spec });
      builds.push(build);
      return build;
    };
    const { validateRenderedVideo } = await import('../lib/video-validation.mjs');
    const orientation = job.orientation || '9:16';
    const assembled = await assembleTopicVideo({
      scenes: plan.scenes,
      clipRenderer,
      narrationFiles,
      musicBuffer: music.wav,
      orientation,
      workDir,
      onStage: async (phase, index, count) => {
        if (phase === 'rendering_scenes') {
          const { error: sceneError } = await supabase.from('template_render_jobs').update({
            current_scene: index + 1, total_scenes: count,
            stage_updated_at: new Date().toISOString(),
          }).eq('id', job.id).eq('claim_token', job.claim_token).select('id').maybeSingle();
          if (sceneError) console.warn('[template-studio-worker] scene progress update failed:', sceneError.message);
          await stage(job, 'rendering_scenes', `Rendering scene ${index + 1} of ${count} with the original ${job.template_id} renderer.`);
        } else if (phase === 'composing') {
          await stage(job, 'composing', 'Concatenating the storyboard and mixing narration with music...');
        }
      },
      validate: async (final, { dims, totalSeconds }) => {
        await stage(job, 'verifying', 'Validating the final MP4 (codecs, dimensions, duration, black frames)...');
        try {
          await validateRenderedVideo(final, {
            width: dims.width, height: dims.height, fps: 30,
            expectedDurationSeconds: totalSeconds,
            durationToleranceSeconds: Math.max(1.5, totalSeconds * 0.08),
            requireAudio: true,
            maxBlackRunSeconds: 0.9,
            maxBlackFrameRatio: 0.06,
          });
        } catch (error) {
          throw new Error(`Template video failed output validation: ${error.message}`);
        }
      },
    });

    // 5. Upload + register (same path as spec mode).
    await stage(job, 'uploading', 'Uploading the video and registering it in the SBA content library.');
    const storagePath = `template-studio/${job.id}/${slugify(job.title)}.mp4`;
    const stored = await uploadFinalVideo({ supabase, bucket: 'lesson-videos', storagePath, buffer: assembled.buffer, contentType: 'video/mp4' });
    await registerOutput(job, assembled.buffer, stored, assembled.durationSeconds);
    await supabase.from('template_render_jobs').update({
      narration: plan.scenes.map((scene, index) => ({
        sceneId: scene.id, heading: scene.heading, spec: scene.spec, seconds: narrationFiles[index].seconds,
      })),
      audio_meta: { music: { style: musicPlan.style, tempo: musicPlan.tempo } },
      duration_seconds: assembled.durationSeconds,
    }).eq('id', job.id).eq('claim_token', job.claim_token);
    console.log(`[template-studio-worker] topic video ready: ${stored.videoUrl} (${assembled.durationSeconds.toFixed(1)}s, ${plan.scenes.length} scenes)`);
    return assembled;
  } finally {
    await rm(workDir, { recursive: true, force: true }).catch(() => {});
  }
}

async function processJob(job) {
  job.leaseLost = false;
  let build = null;
  const heartbeatTimer = setInterval(() => heartbeat(job).catch(error => {
    console.error('[template-studio-worker] heartbeat:', error.message);
    if (/lease was lost/i.test(error.message)) job.leaseLost = true;
  }), HEARTBEAT_MS);
  heartbeatTimer.unref?.();
  try {
    console.log(`[template-studio-worker] Rendering ${job.template_id}: ${job.title} (${job.id}, mode ${job.mode || 'spec'})`);
    if (job.mode === 'topic') {
      await renderTopicJob(job);
      return;
    }
    await stage(job, 'rendering', `Running original ${job.template_id} HyperFrames renderer.`);
    build = await buildUpstreamTemplate({ templateId: job.template_id, spec: job.spec });
    assertLease(job);
    const duration = await videoDuration(build.outputPath);
    const buffer = await readFile(build.outputPath);
    if (!buffer.length) throw new Error('Original renderer produced an empty MP4.');
    if ((process.env.VIDEO_STORAGE_PROVIDER || 'r2').toLowerCase() === 'supabase' && buffer.length > 50 * 1024 * 1024) {
      throw new Error('Rendered MP4 exceeds the live lesson-videos bucket limit (50 MiB). Configure the existing R2 video-storage provider for larger output.');
    }
    await stage(job, 'uploading', 'Uploading the rendered MP4 through SBA video storage.');
    const storagePath = `template-studio/${job.id}/${slugify(job.title)}.mp4`;
    const stored = await uploadFinalVideo({ supabase, bucket: 'lesson-videos', storagePath, buffer, contentType: 'video/mp4' });
    assertLease(job);
    await registerOutput(job, buffer, stored, duration);
    console.log(`[template-studio-worker] Ready: ${stored.videoUrl}`);
  } catch (error) {
    console.error(`[template-studio-worker] Job ${job.id} failed:`, error);
    await fail(job, error?.message || error);
  } finally {
    clearInterval(heartbeatTimer);
    if (build) await cleanupUpstreamTemplateBuild(build).catch(error => console.warn('Workspace cleanup:', error.message));
  }
}
async function tick() {
  const { data, error } = await supabase.rpc('claim_template_render_job', { p_worker_id: WORKER_ID });
  if (error) throw new Error(`Queue claim failed: ${error.message}`);
  const job = Array.isArray(data) ? data[0] : data;
  if (!job) return 'idle';
  await processJob(job);
  return 'processed';
}
async function runOnce() {
  const started = Date.now();
  let processed = 0;
  while (!stopping && Date.now() - started < RUN_ONCE_MAX_MS) {
    const result = await tick();
    if (result === 'idle') break;
    processed += 1;
  }
  console.log(`[template-studio-worker] Finished; processed ${processed} job(s).`);
}
async function loop() {
  if (stopping) return;
  try { await tick(); } catch (error) { console.error('[template-studio-worker] tick:', error); }
  if (!stopping) setTimeout(loop, Math.max(3000, Number(process.env.TEMPLATE_STUDIO_WORKER_POLL_MS || 15000)));
}
process.on('SIGINT', () => { stopping = true; });
process.on('SIGTERM', () => { stopping = true; });
if (RUN_ONCE) runOnce().catch(error => { console.error(error); process.exitCode = 1; });
else loop();
