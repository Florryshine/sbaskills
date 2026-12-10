#!/usr/bin/env node
// Dedicated worker for the original upstream HyperFrames/Three.js Template Studio renderers.
// The admin API only enqueues. This process owns rendering, storage and Social Engine registration.
import 'dotenv/config';
import { createClient } from '@supabase/supabase-js';
import { hostname } from 'node:os';
import { randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildUpstreamTemplate, cleanupUpstreamTemplateBuild } from '../lib/template-studio/upstream-runtime.mjs';
import { uploadFinalVideo } from '../lib/storage/videoStorage.js';

const execFileAsync = promisify(execFile);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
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
async function processJob(job) {
  job.leaseLost = false;
  let build = null;
  const heartbeatTimer = setInterval(() => heartbeat(job).catch(error => {
    console.error('[template-studio-worker] heartbeat:', error.message);
    if (/lease was lost/i.test(error.message)) job.leaseLost = true;
  }), HEARTBEAT_MS);
  heartbeatTimer.unref?.();
  try {
    console.log(`[template-studio-worker] Rendering ${job.template_id}: ${job.title} (${job.id})`);
    await stage(job, 'rendering', `Running original ${job.template_id} HyperFrames renderer.`);
    build = await buildUpstreamTemplate({ templateId: job.template_id, spec: job.spec });
    assertLease(job);
    const duration = await videoDuration(build.outputPath);
    const buffer = await readFile(build.outputPath);
    if (!buffer.length) throw new Error('Original renderer produced an empty MP4.');
    if ((process.env.VIDEO_STORAGE_PROVIDER || 'supabase').toLowerCase() === 'supabase' && buffer.length > 50 * 1024 * 1024) {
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
