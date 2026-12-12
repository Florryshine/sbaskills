#!/usr/bin/env node
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
import { createClient } from '@supabase/supabase-js';
import { hostname } from 'node:os';
import { randomUUID } from 'node:crypto';
import { readFile, rm } from 'node:fs/promises';
import { uploadFinalVideo } from '../lib/storage/videoStorage.js';
import { buildUpstreamTemplate } from '../lib/template-studio/upstream-runtime.mjs';
const url = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) throw new Error('[upstream-template-worker] Supabase URL and service role key are required.');
const supabase = createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
const workerId = `${hostname()}-upstream-template-${process.pid}-${randomUUID().slice(0, 8)}`;
const pollMs = Math.max(3000, Number(process.env.UPSTREAM_TEMPLATE_POLL_MS || 12000));
const heartbeatMs = Math.max(10000, Number(process.env.UPSTREAM_TEMPLATE_HEARTBEAT_MS || 30000));
const runOnce = process.env.UPSTREAM_TEMPLATE_RUN_ONCE === '1';
let stopping = false;
async function heartbeat(job) {
  const { data, error } = await supabase.from('upstream_template_jobs').update({ heartbeat_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq('id', job.id).eq('claim_token', job.claim_token).eq('status', 'processing').select('id').maybeSingle();
  if (error) throw new Error(`Heartbeat failed: ${error.message}`);
  if (!data) throw new Error('Render lease was lost.');
}
async function processJob(job) {
  let lostLease = false;
  let result;
  const timer = setInterval(() => heartbeat(job).catch((err) => { console.error('[upstream-template-worker] heartbeat:', err.message); if (/lease was lost/i.test(err.message)) lostLease = true; }), heartbeatMs);
  timer.unref?.();
  try {
    const { data: stage, error: stageError } = await supabase.from('upstream_template_jobs').update({ stage: 'rendering', stage_message: `Rendering ${job.template_id} with its original upstream builder.`, updated_at: new Date().toISOString() }).eq('id', job.id).eq('claim_token', job.claim_token).select('id').maybeSingle();
    if (stageError || !stage) throw new Error(stageError?.message || 'Render lease was lost.');
    result = await buildUpstreamTemplate({ templateId: job.template_id, spec: job.spec, timeout: Number(process.env.UPSTREAM_TEMPLATE_RENDER_TIMEOUT_MS || 900000) });
    if (lostLease) throw new Error('Render lease was lost before upload.');
    const buffer = await readFile(result.outputPath);
    const uploaded = await uploadFinalVideo({ supabase, bucket: 'lesson-videos', storagePath: `upstream-templates/${job.template_id}/${job.id}.mp4`, buffer, contentType: 'video/mp4' });
    if (lostLease) throw new Error('Render lease was lost after upload; refusing to complete another worker job.');
    let mediaFileId = null;
    if (job.content_asset_id) {
      const { data: media, error: mediaError } = await supabase.from('media_files').insert({ content_asset_id: job.content_asset_id, media_type: 'video', role: 'primary', position: 0, url: uploaded.videoUrl, source: 'render' }).select('id').single();
      if (mediaError) throw new Error(`Video uploaded, but media_files attachment failed: ${mediaError.message}`);
      mediaFileId = media.id;
    }
    const { data: completed, error: completeError } = await supabase.from('upstream_template_jobs').update({ status: 'completed', stage: 'completed', stage_message: 'Original upstream renderer completed and video verified.', video_url: uploaded.videoUrl, storage_path: uploaded.storagePath, storage_provider: uploaded.provider, bytes: uploaded.bytes, media_file_id: mediaFileId, error_message: null, claim_token: null, worker_id: null, claimed_at: null, heartbeat_at: null, updated_at: new Date().toISOString() }).eq('id', job.id).eq('claim_token', job.claim_token).select('id').maybeSingle();
    if (completeError || !completed) throw new Error(completeError?.message || 'Lost render lease before completion update.');
    console.log(`[upstream-template-worker] completed ${job.id}: ${uploaded.videoUrl}`);
  } catch (error) {
    console.error(`[upstream-template-worker] failed ${job.id}:`, error);
    await supabase.from('upstream_template_jobs').update({ status: 'failed', stage: 'failed', stage_message: 'Upstream render failed.', error_message: String(error.message || error).slice(0, 3000), claim_token: null, worker_id: null, claimed_at: null, heartbeat_at: null, updated_at: new Date().toISOString() }).eq('id', job.id).eq('claim_token', job.claim_token);
  } finally {
    clearInterval(timer);
    if (result?.workDir) await rm(result.workDir, { recursive: true, force: true }).catch(() => {});
  }
}
async function tick() {
  const { data, error } = await supabase.rpc('claim_upstream_template_job', { p_worker_id: workerId });
  if (error) { console.error('[upstream-template-worker] claim failed:', error.message); return false; }
  const job = Array.isArray(data) ? data[0] : data;
  if (!job) return false;
  console.log(`[upstream-template-worker] claimed ${job.id} (${job.template_id}) attempt ${job.attempt_count}`);
  await processJob(job);
  return true;
}
async function main() {
  console.log(`[upstream-template-worker] ${workerId} polling every ${pollMs}ms`);
  do { const worked = await tick(); if (runOnce) break; if (!worked) await new Promise((resolve) => setTimeout(resolve, pollMs)); } while (!stopping);
}
process.on('SIGINT', () => { stopping = true; });
process.on('SIGTERM', () => { stopping = true; });
main().catch((error) => { console.error('[upstream-template-worker] fatal:', error); process.exit(1); });
