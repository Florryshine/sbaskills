#!/usr/bin/env node
'use strict';

require('dotenv').config();
const { createClient } = require('@supabase/supabase-js');
const { execFile: execFileCb } = require('node:child_process');
const { promisify } = require('node:util');
const { mkdtemp, readFile, rm, writeFile } = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { parseDetectedBpm, parseTimeEvents, summarizeBeatGrid, analyseAudioFile } = require('../lib/music-intelligence/analysis.cjs');

const execFile = promisify(execFileCb);
const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const supabase = SUPABASE_URL && SERVICE_ROLE_KEY
  ? createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { autoRefreshToken: false, persistSession: false } })
  : null;
const WORKER_ID = `${os.hostname()}-music-audio-${process.pid}-${randomUUID().slice(0, 8)}`;
const OUTPUT_BUCKET = 'music-studio-media';
const HEARTBEAT_MS = 20000;
const RUN_ONCE = process.env.MUSIC_AUDIO_RUN_ONCE === '1';
const MAX_RUNTIME_MS = Number(process.env.MUSIC_AUDIO_MAX_RUNTIME_MS || 45 * 60 * 1000);
let leaseLost = false;
let heartbeatTimer = null;

function assertSafeTrack(track) {
  const allowed = new Set(['music-studio-beats', 'music-studio-media', 'lesson-videos']);
  if (!track || !allowed.has(track.bucket) || typeof track.storage_path !== 'string'
      || !track.storage_path.trim() || track.storage_path.startsWith('/')
      || track.storage_path.split('/').includes('..')) {
    throw new Error('A source track contains an invalid storage bucket or path.');
  }
}

function tempoFilters(factor) {
  if (!Number.isFinite(factor) || factor <= 0) throw new Error('Invalid tempo factor.');
  const filters = [];
  let remaining = factor;
  while (remaining > 2) { filters.push('atempo=2'); remaining /= 2; }
  while (remaining < 0.5) { filters.push('atempo=0.5'); remaining /= 0.5; }
  if (Math.abs(remaining - 1) > 0.0001) filters.push(`atempo=${Number(remaining.toFixed(6))}`);
  return filters;
}

function buildTrackFilters(settings = {}, targetBpm = null, detectedBpm = null) {
  const filters = ['aformat=sample_fmts=fltp:sample_rates=44100:channel_layouts=stereo'];
  const pitch = Number(settings.pitch_shift_semitones || 0);
  if (!Number.isFinite(pitch) || pitch < -6 || pitch > 6) throw new Error('Pitch shift must be between -6 and +6 semitones.');
  if (pitch) {
    const rate = Math.pow(2, pitch / 12);
    filters.push(`asetrate=${Math.round(44100 * rate)}`, 'aresample=44100', ...tempoFilters(1 / rate));
  }

  const sourceBpm = Number(settings.bpm || detectedBpm || 0);
  if (targetBpm && sourceBpm > 0) {
    const factor = Number(targetBpm) / sourceBpm;
    if (Math.abs(factor - 1) > 0.005) filters.push(...tempoFilters(factor));
  }

  const offset = Number(settings.offset_ms || 0);
  if (!Number.isInteger(offset) || Math.abs(offset) > 30000) throw new Error('Track offset must be within ±30 seconds.');
  if (offset > 0) filters.push(`adelay=${offset}|${offset}`);
  if (offset < 0) filters.push(`atrim=start=${Math.abs(offset) / 1000}`, 'asetpts=PTS-STARTPTS');

  const gain = Number(settings.gain_db || 0);
  const pan = Number(settings.pan || 0);
  if (!Number.isFinite(gain) || gain < -24 || gain > 12) throw new Error('Track gain is outside the supported range.');
  if (!Number.isFinite(pan) || pan < -1 || pan > 1) throw new Error('Track pan must be between -1 and +1.');
  filters.push(`volume=${gain.toFixed(2)}dB`);
  const left = pan > 0 ? 1 - pan : 1;
  const right = pan < 0 ? 1 + pan : 1;
  filters.push(`pan=stereo|c0=${left.toFixed(4)}*c0|c1=${right.toFixed(4)}*c1`);
  return filters;
}

async function detectBpm(file) {
  try {
    const { stdout, stderr } = await execFile('aubio', ['tempo', '-i', file], { timeout: 30000, maxBuffer: 1024 * 1024 });
    return parseDetectedBpm(`${stdout}\n${stderr}`);
  } catch (error) {
    console.warn('[music-audio-worker] BPM detection unavailable:', error.message);
    return null;
  }
}

async function detectTimeEvents(file, mode) {
  try {
    const { stdout, stderr } = await execFile('aubio', [mode, '-i', file], {
      timeout: 30000, maxBuffer: 2 * 1024 * 1024,
    });
    return parseTimeEvents(`${stdout}\n${stderr}`);
  } catch (error) {
    console.warn(`[music-audio-worker] ${mode} analysis unavailable:`, error.message);
    return [];
  }
}

async function analyseMusicTrack(file, settings = {}) {
  if (settings.analyze_music === false) return null;
  const [full, aubioBpm, aubioBeats, aubioOnsets] = await Promise.all([
    analyseAudioFile(file),
    settings.bpm ? Promise.resolve(Number(settings.bpm)) : detectBpm(file),
    detectTimeEvents(file, 'beat'),
    detectTimeEvents(file, 'onset'),
  ]);
  const beatTimes = full?.beat_times?.length ? full.beat_times : aubioBeats;
  const onsetTimes = full?.onset_times?.length ? full.onset_times : aubioOnsets;
  const measuredBpm = full?.tempo?.bpm || aubioBpm;
  return {
    ...(full || {}),
    bpm: Number.isFinite(measuredBpm) && measuredBpm >= 40 && measuredBpm <= 240 ? measuredBpm : null,
    beat_times: beatTimes,
    onset_times: onsetTimes,
    rhythm: summarizeBeatGrid(beatTimes),
    analyzer: full ? 'librosa' : 'aubio',
    version: full ? 2 : 1,
  };
}

async function updateClaimed(job, patch, label = 'job update') {
  const { data, error } = await supabase.from('music_render_jobs')
    .update({ ...patch, updated_at: new Date().toISOString() })
    .eq('id', job.id).eq('claim_token', job.claim_token).eq('status', 'processing')
    .select('id').maybeSingle();
  if (error) throw new Error(`Could not save ${label}: ${error.message}`);
  if (!data) {
    leaseLost = true;
    throw new Error(`Music audio-production lease was lost before ${label}.`);
  }
}

async function heartbeat(job, stage, progress, message) {
  const { data, error } = await supabase.rpc('music_render_heartbeat', {
    p_job_id: job.id,
    p_claim_token: job.claim_token,
    p_stage: stage || null,
    p_progress: progress == null ? null : progress,
    p_message: message || null,
  });
  if (error) throw new Error(`Heartbeat failed: ${error.message}`);
  if (!data) {
    leaseLost = true;
    throw new Error('Music audio-production lease was lost.');
  }
}

async function registerWorker(currentJobId = null) {
  const { error } = await supabase.from('music_render_workers').upsert({
    worker_id: WORKER_ID,
    last_seen_at: new Date().toISOString(),
    current_job_id: currentJobId,
    info: { runtime: 'github-actions+node+ffmpeg', pool: 'cpu_audio' },
  });
  if (error) console.warn('[music-audio-worker] worker heartbeat failed:', error.message);
}

async function downloadTrack(track, destination) {
  assertSafeTrack(track);
  const { data, error } = await supabase.storage.from(track.bucket).download(track.storage_path);
  if (error || !data) throw new Error(`Could not download ${track.role || 'source track'}: ${error?.message || 'empty storage response'}`);
  const bytes = Buffer.from(await data.arrayBuffer());
  if (bytes.length < 256) throw new Error(`Source track ${track.role || ''} is empty or invalid.`);
  await writeFile(destination, bytes);
}

async function probeDuration(file) {
  const { stdout } = await execFile('ffprobe', [
    '-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', file,
  ]);
  const duration = Number(stdout.trim());
  if (!Number.isFinite(duration) || duration <= 0) throw new Error('FFprobe could not determine the exported audio duration.');
  return duration;
}

async function uploadFile(localPath, storagePath, contentType) {
  const bytes = await readFile(localPath);
  const { error } = await supabase.storage.from(OUTPUT_BUCKET).upload(storagePath, bytes, {
    contentType, upsert: true, cacheControl: '31536000',
  });
  if (error) throw new Error(`Upload failed for ${storagePath}: ${error.message}`);
  const { data } = supabase.storage.from(OUTPUT_BUCKET).getPublicUrl(storagePath);
  return { url: data.publicUrl, storage_path: storagePath, size: bytes.byteLength, mime_type: contentType };
}

async function attachMedia(job, exports, duration) {
  if (!job.content_asset_id) return [];
  const rows = [
    { media_type: 'audio', role: 'audio', position: 0, item: exports.wav, alt_text: `Mixed audio master: ${job.title}` },
    { media_type: 'audio', role: 'audio', position: 1, item: exports.mp3, alt_text: `MP3 audio master: ${job.title}` },
  ];
  const ids = [];
  for (const row of rows) {
    const { data: existing, error: findError } = await supabase.from('media_files')
      .select('id').eq('content_asset_id', job.content_asset_id)
      .eq('storage_path', row.item.storage_path).maybeSingle();
    if (findError) throw new Error(`Could not check existing audio media: ${findError.message}`);
    if (existing?.id) { ids.push(existing.id); continue; }
    const { data, error } = await supabase.from('media_files').insert({
      content_asset_id: job.content_asset_id,
      media_type: row.media_type,
      role: row.role,
      position: row.position,
      url: row.item.url,
      storage_path: row.item.storage_path,
      duration_seconds: duration,
      file_size_bytes: row.item.size,
      mime_type: row.item.mime_type,
      source: 'ai_generated',
      alt_text: row.alt_text,
    }).select('id').single();
    if (error) throw new Error(`Could not attach mixed audio to the saved song: ${error.message}`);
    ids.push(data.id);
  }
  return ids;
}

async function processJob(job) {
  leaseLost = false;
  const dir = await mkdtemp(path.join(os.tmpdir(), `sba-audio-${job.id}-`));
  heartbeatTimer = setInterval(() => {
    heartbeat(job, null, null, null).catch((error) => {
      leaseLost = true;
      console.error('[music-audio-worker] heartbeat error:', error.message);
    });
    registerWorker(job.id);
  }, HEARTBEAT_MS);

  try {
    if (job.generation_mode !== 'audio_production' || !Array.isArray(job.payload?.tracks)
        || job.payload.tracks.length < 1 || job.payload.tracks.length > 16) {
      throw new Error('Audio-production job must contain 1–16 source tracks.');
    }
    await registerWorker(job.id);
    await heartbeat(job, 'downloading', 5, 'Preparing source tracks for mixing');

    const options = job.payload.options || {};
    const targetBpm = options.target_bpm == null ? null : Number(options.target_bpm);
    if (targetBpm !== null && (!Number.isFinite(targetBpm) || targetBpm < 40 || targetBpm > 240)) {
      throw new Error('Target BPM must be between 40 and 240.');
    }

    const inputs = [];
    const stems = [];
    for (let i = 0; i < job.payload.tracks.length; i += 1) {
      if (leaseLost) throw new Error('Worker lease lost while downloading tracks.');
      const track = job.payload.tracks[i];
      assertSafeTrack(track);
      const input = path.join(dir, `source-${i + 1}`);
      await downloadTrack(track, input);
      const settings = track.settings || {};
      const analysis = await analyseMusicTrack(input, settings);
      const bpm = Number(settings.bpm || analysis?.bpm || 0) || null;
      if (targetBpm && !bpm && settings.analyze_music !== false) {
        console.warn(`[music-audio-worker] Could not detect BPM for ${track.role || i + 1}; tempo left unchanged.`);
      }
      const stem = path.join(dir, `stem-${i + 1}.wav`);
      const filters = buildTrackFilters(settings, targetBpm, bpm);
      await execFile('ffmpeg', [
        '-hide_banner', '-loglevel', 'error', '-y', '-i', input,
        '-vn', '-af', filters.join(','), '-ar', '44100', '-ac', '2',
        '-c:a', 'pcm_s24le', stem,
      ], { timeout: 10 * 60 * 1000, maxBuffer: 4 * 1024 * 1024 });
      inputs.push(stem);
      stems.push({ role: String(track.role || `track-${i + 1}`), source_bucket: track.bucket,
        source_storage_path: track.storage_path, detected_bpm: bpm, settings, music_analysis: analysis });
      await heartbeat(job, 'processing', Math.min(35, 8 + Math.round(((i + 1) / job.payload.tracks.length) * 27)),
        `Prepared audio track ${i + 1}/${job.payload.tracks.length}`);
    }

    if (leaseLost) throw new Error('Worker lease lost before mixing.');
    const wavPath = path.join(dir, 'master.wav');
    const filterParts = inputs.map((_, i) => `[${i}:a]`).join('')
      + `amix=inputs=${inputs.length}:duration=longest:dropout_transition=0:normalize=0,alimiter=limit=0.95`;
    const args = ['-hide_banner', '-loglevel', 'error', '-y'];
    for (const input of inputs) args.push('-i', input);
    args.push('-filter_complex', filterParts, '-ar', '44100', '-ac', '2', '-c:a', 'pcm_s24le', wavPath);
    await execFile('ffmpeg', args, { timeout: 15 * 60 * 1000, maxBuffer: 4 * 1024 * 1024 });

    const duration = await probeDuration(wavPath);
    await heartbeat(job, 'encoding', 75, 'Encoding WAV and MP3 master exports');
    const mp3Path = path.join(dir, 'master.mp3');
    await execFile('ffmpeg', [
      '-hide_banner', '-loglevel', 'error', '-y', '-i', wavPath,
      '-codec:a', 'libmp3lame', '-b:a', '320k', '-ar', '44100', '-ac', '2', mp3Path,
    ], { timeout: 10 * 60 * 1000, maxBuffer: 4 * 1024 * 1024 });

    if (leaseLost) throw new Error('Worker lease lost before export upload.');
    await heartbeat(job, 'uploading', 88, 'Uploading mastered audio exports');
    const prefix = `music-audio-production/${job.id}`;
    const [wav, mp3] = await Promise.all([
      uploadFile(wavPath, `${prefix}/master.wav`, 'audio/wav'),
      uploadFile(mp3Path, `${prefix}/master.mp3`, 'audio/mpeg'),
    ]);
    const stemExports = await Promise.all(inputs.map((stemPath, index) =>
      uploadFile(stemPath, `${prefix}/stems/track-${index + 1}.wav`, 'audio/wav')
    ));
    const exportedStems = stems.map((stem, index) => ({ ...stem, export: stemExports[index] }));
    const mediaIds = await attachMedia(job, { wav, mp3 }, duration);
    const exports = { wav, mp3 };
    await updateClaimed(job, {
      status: 'completed',
      stage: 'completed',
      stage_message: 'Audio mix completed and exported successfully',
      progress: 100,
      audio_url: wav.url,
      audio_storage_path: wav.storage_path,
      audio_stems: exportedStems,
      audio_exports: exports,
      audio_mastering_metadata: {
        sample_rate: 44100, channels: 2, bit_depth: 24, mp3_bitrate_kbps: 320,
        target_bpm: targetBpm, duration_seconds: duration, limiter: '0.95',
        analysis_version: 1,
        analysed_tracks: stems.filter((stem) => stem.music_analysis).length,
        beat_grid_available: stems.some((stem) => (stem.music_analysis?.beat_times || []).length > 0),
      },
      media_file_ids: mediaIds,
      completed_at: new Date().toISOString(),
      claim_token: null, worker_id: null, claimed_at: null, heartbeat_at: null,
      error_message: null,
    }, 'completion');
    console.log(`[music-audio-worker] completed ${job.id}: ${wav.url}`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`[music-audio-worker] job ${job.id} failed:`, message);
    if (!leaseLost) {
      const { error: updateError } = await supabase.from('music_render_jobs').update({
        status: 'failed', stage: 'failed', stage_message: 'Audio production failed',
        error_message: message.slice(0, 1800), updated_at: new Date().toISOString(),
        claim_token: null, worker_id: null, claimed_at: null, heartbeat_at: null,
      }).eq('id', job.id).eq('claim_token', job.claim_token).eq('status', 'processing');
      if (updateError) console.error('[music-audio-worker] could not record failure:', updateError.message);
    }
  } finally {
    if (heartbeatTimer) clearInterval(heartbeatTimer);
    heartbeatTimer = null;
    await registerWorker(null);
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

async function main() {
  if (!supabase) throw new Error('Missing Supabase URL or service-role key.');
  const deadline = Date.now() + MAX_RUNTIME_MS;
  await registerWorker(null);
  do {
    const { data, error } = await supabase.rpc('claim_music_render_job', {
      p_worker_id: WORKER_ID,
      p_worker_pool: 'cpu_audio',
    });
    if (error) throw new Error(`Could not claim audio-production job: ${error.message}`);
    const job = Array.isArray(data) ? data[0] : data;
    if (!job) {
      console.log('[music-audio-worker] no queued audio-production jobs.');
      break;
    }
    console.log(`[music-audio-worker] claimed ${job.id}: ${job.title}`);
    await processJob(job);
  } while (!RUN_ONCE && Date.now() < deadline);
  await registerWorker(null);
}

if (require.main === module) {
  main().catch((error) => {
    console.error('[music-audio-worker] fatal:', error);
    process.exit(1);
  });
}

module.exports = { assertSafeTrack, tempoFilters, buildTrackFilters, parseDetectedBpm, processJob, main };
