#!/usr/bin/env bun
// Cartoon Animation Studio durable worker.
// API routes enqueue; this process claims jobs atomically, heartbeats the lease,
// generates storyboard/narration, renders with the existing SBA Remotion install,
// and registers the MP4 in the existing content_assets/media_files library.

import 'dotenv/config';
import { createClient } from '@supabase/supabase-js';
import { hostname } from 'node:os';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { uploadFinalVideo, uploadStoredAsset } from '../lib/storage/videoStorage.js';
import { extractChapterSource } from '../lib/literature/chapter-content.js';

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!SUPABASE_URL || !SERVICE_ROLE_KEY) {
  console.error('[cartoon-worker] Supabase URL and service-role key are required.');
  process.exit(1);
}
const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const require = createRequire(import.meta.url);
const REPO_ROOT = process.cwd();
const WORKER_ID = `${hostname()}-cartoon-${process.pid}-${randomUUID().slice(0, 8)}`;
const POLL_MS = Math.max(3000, Number(process.env.CARTOON_WORKER_POLL_MS || 12000));
const HEARTBEAT_MS = Math.max(10000, Number(process.env.CARTOON_WORKER_HEARTBEAT_MS || 25000));
const RUN_ONCE = process.env.CARTOON_RUN_ONCE === '1';
const AUDIO_BUCKET = 'cartoon-assets';
const VIDEO_BUCKET = 'lesson-videos';
const MAX_RUN_MS = Number(process.env.CARTOON_RUN_ONCE_MAX_MS || 40 * 60 * 1000);
let stopping = false;
let currentJobId = null;
let lastClaimError = null;

const { synthesizeLine, getAudioMimeType, getAudioExtension } = await import('../lib/podcastTTS.js');
const { normalizeAudio } = await import('../lib/whiteboard/audio.js');
const { generateStoryboard } = await import('../cartoon/server/storyboard.ts');
const { wordsFor, countWords } = await import('./cartoon-timing.js');
const { createDialogueTurns, separateCastMembers, voiceForCharacter } = await import('./cartoon-dialogue.js');
const { failureDisposition } = await import('./cartoon-job-policy.js');
const { buildMusicPlan } = await import('../lib/motion/direction-engine.js');
const { renderMusicBed } = await import('../lib/motion/audio/music.js');
const { buildSfxKit } = await import('../lib/motion/audio/sfx.js');
const { analyseAudioFile } = require('../lib/music-intelligence/analysis.cjs');
const { buildMusicReactiveEvents } = require('../lib/music-intelligence/reactivity.cjs');

function log(...args) { console.log('[cartoon-worker]', ...args); }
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
  return new Promise(resolve => {
    const child = spawn('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]);
    let out = '';
    const timer = setTimeout(() => child.kill('SIGKILL'), 12000);
    child.stdout.on('data', d => { out += d.toString(); });
    child.on('close', code => {
      clearTimeout(timer);
      const n = code === 0 ? Number.parseFloat(out.trim()) : NaN;
      resolve(Number.isFinite(n) && n > 0 ? n : Math.max(1.6, countWords(text) / 2.6 + 0.5));
    });
    child.on('error', () => { clearTimeout(timer); resolve(Math.max(1.6, countWords(text) / 2.6 + 0.5)); });
  });
}
function assertLease(job) {
  if (job.leaseLost) throw new Error('Cartoon job lease was lost; this worker will not save stale results.');
}
async function registerWorker() {
  const { error } = await supabase.from('cartoon_workers').upsert({
    worker_id: WORKER_ID, last_seen_at: new Date().toISOString(),
    current_job_id: currentJobId,
    info: { node: process.version, bun: typeof Bun !== 'undefined' ? Bun.version : null, last_error: lastClaimError },
  });
  if (error) log('worker liveness update failed:', error.message);
}
async function heartbeat(job) {
  const { data, error } = await supabase.rpc('cartoon_job_heartbeat', {
    p_job_id: job.id, p_claim_token: job.claim_token,
    p_stage: job.stage || null, p_progress: job.progress ?? null,
    p_message: job.stage_message || null,
  });
  if (error) throw new Error('Heartbeat failed: ' + error.message);
  if (data !== true) throw new Error('Cartoon job lease was lost.');
}
async function setStage(job, stage, progress, message) {
  assertLease(job);
  job.stage = stage;
  job.progress = Math.max(0, Math.min(100, Math.round(progress)));
  job.stage_message = String(message || '').slice(0, 300);
  const { data: ownedJob, error } = await supabase.from('cartoon_jobs').update({
    stage, progress: job.progress, stage_message: job.stage_message, updated_at: new Date().toISOString(),
  }).eq('id', job.id).eq('claim_token', job.claim_token).eq('status', 'processing').select('id').maybeSingle();
  if (error) throw new Error('Could not update job progress: ' + error.message);
  if (!ownedJob) { job.leaseLost = true; throw new Error('Cartoon job lease was lost.'); }
  const { error: projectError } = await supabase.from('cartoon_projects').update({
    stage, progress: job.progress, stage_message: job.stage_message, updated_at: new Date().toISOString(),
  }).eq('id', job.project_id);
  if (projectError) throw new Error('Could not update project progress: ' + projectError.message);
}
async function failJob(job, error) {
  const message = String(error?.message || error || 'Unknown Cartoon worker error').slice(0, 1800);
  const disposition = failureDisposition(job);
  const { canRetry, nextStatus, nextStage, nextMessage } = disposition;
  const { data: ownedJob, error: failError } = await supabase.from('cartoon_jobs').update({
    status: nextStatus, stage: nextStage, stage_message: nextMessage,
    error_message: message, claim_token: null, worker_id: null,
    claimed_at: null, heartbeat_at: null, updated_at: new Date().toISOString(),
  }).eq('id', job.id).eq('claim_token', job.claim_token).select('id').maybeSingle();
  if (failError) log('could not record job failure:', failError.message);
  // A worker whose lease was reclaimed must never overwrite the newer worker's project state.
  if (!ownedJob) return;
  await supabase.from('cartoon_projects').update({
    status: canRetry ? 'queued' : 'failed',
    stage: nextStage,
    stage_message: canRetry ? nextMessage : 'Production failed after retries.',
    error_message: message, updated_at: new Date().toISOString(),
  }).eq('id', job.project_id);
  log(canRetry ? 'job requeued for retry:' : 'job failed permanently:', job.id, message);
}
async function loadProject(job) {
  const { data, error } = await supabase.from('cartoon_projects').select('*').eq('id', job.project_id).maybeSingle();
  if (error) throw new Error('Project lookup failed: ' + error.message);
  if (!data) throw new Error('Cartoon project no longer exists.');
  return data;
}
async function loadKnowledgeAsset(id, topic, subject) {
  let query = supabase.from('knowledge_assets')
    .select('id,keyword,subject,summary,sub_topics,key_concepts,definitions,facts,raw_content,chapter_text,chapter_reference,source,topic_type');
  if (id) query = query.eq('id', id);
  else query = query.eq('keyword', topic).eq('subject', subject).limit(1);
  const { data, error } = await query.maybeSingle();
  if (error) throw new Error('Knowledge Asset lookup failed: ' + error.message);
  return data || null;
}
function asJsonArray(value) {
  if (Array.isArray(value)) return value;
  if (typeof value === 'string') { try { const parsed = JSON.parse(value); return Array.isArray(parsed) ? parsed : []; } catch {} }
  return [];
}
async function ensureKnowledgeAsset(project, spec, subject) {
  if (project.knowledge_asset_id) return project.knowledge_asset_id;
  const keyword = String(spec.title || project.custom_topic || project.title).trim().slice(0, 200);
  const { data: found, error: findError } = await supabase.from('knowledge_assets')
    .select('id').eq('keyword', keyword).eq('subject', subject).limit(1).maybeSingle();
  if (findError) throw new Error('Knowledge Asset reuse lookup failed: ' + findError.message);
  if (found?.id) return found.id;
  const subTopics = spec.scenes.slice(0, 8).map(scene => ({ title: scene.heading, explanation: scene.narration }));
  const { data, error } = await supabase.from('knowledge_assets').insert({
    keyword, topic_type: 'creator_video', subject,
    summary: String(spec.description || spec.caption || keyword).slice(0, 1800),
    raw_content: JSON.stringify(spec).slice(0, 16000),
    sub_topics: subTopics,
    key_concepts: spec.scenes.map(s => s.heading).slice(0, 12),
    definitions: [], examples: [], facts: [], common_mistakes: [],
    learning_objectives: [], status: 'draft', source: 'cartoon_animation_engine',
  }).select('id').single();
  if (error) throw new Error('Could not create linked Knowledge Asset: ' + error.message);
  return data.id;
}
function sceneTokens(scene) {
  const stop = new Set(['about','after','again','also','because','before','being','between','could','does','from','have','into','just','more','most','other','should','some','than','that','their','there','these','this','those','through','today','what','when','where','which','while','with','would','your','learn','learning','friends']);
  return new Set((String(scene.heading || '') + ' ' + String(scene.narration || ''))
    .toLowerCase().match(/[a-z0-9]{3,}/g)?.filter(word => !stop.has(word)) || []);
}
async function attachVisualAssets(spec, subject) {
  const { data, error } = await supabase.from('visual_assets')
    .select('id,name,description,subject,category,keywords,public_url,license,attribution_required,attribution')
    .eq('is_active', true)
    .order('usage_count', { ascending: false })
    .limit(120);
  if (error) {
    log('shared visual library lookup skipped:', error.message);
    return spec;
  }
  const assets = data || [];
  if (!assets.length) return spec;
  for (const scene of spec.scenes) {
    const tokens = sceneTokens(scene);
    const ranked = assets.map(asset => {
      const text = [asset.name, asset.description, ...(asset.keywords || [])].join(' ').toLowerCase();
      let score = 0;
      for (const token of tokens) if (text.includes(token)) score += token.length >= 7 ? 3 : 1;
      if (String(asset.subject || '').toLowerCase() === String(subject || '').toLowerCase()) score += 2;
      if (String(asset.subject || '').toLowerCase() === 'general') score += 0.5;
      return { asset, score };
    }).filter(item => item.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 2);
    scene.customAssets = ranked.map(({ asset }, index) => ({
      assetId: asset.id,
      url: asset.public_url,
      x: index === 0 ? 790 : 220,
      y: index === 0 ? 330 : 430,
      scale: 0.78,
      popAt: 0.5 + index * 0.35,
      name: asset.name,
      license: asset.attribution_required
        ? `${asset.license} — ${asset.attribution || 'attribution required'}`
        : asset.license,
    }));
  }
  return spec;
}
async function makeStoryboard(job, project) {
  const subject = String(job.payload?.subject || 'General').slice(0, 80);
  const topicHint = String(project.custom_topic || project.title || '').trim();
  const ka = await loadKnowledgeAsset(project.knowledge_asset_id, topicHint, subject);
  const topic = String(project.custom_topic || ka?.keyword || project.title || '').trim();
  const kaLike = ka ? {
    keyword: ka.keyword, subject: ka.subject || subject, summary: ka.summary || topic,
    subTopics: JSON.stringify(asJsonArray(ka.sub_topics)),
    keyConcepts: JSON.stringify(asJsonArray(ka.key_concepts)),
    definitions: JSON.stringify(asJsonArray(ka.definitions)),
    facts: JSON.stringify(asJsonArray(ka.facts)),
    rawContent: extractChapterSource(ka),
    chapterReference: String(ka.chapter_reference || ka.keyword || topic).slice(0, 120),
  } : { keyword: topic, subject, summary: topic, rawContent: '' };
  await setStage(job, 'scripting', 8, 'Creating the cartoon storyboard...');
  const generated = await generateStoryboard(kaLike, topic, Number(project.target_duration_seconds || job.payload?.targetDurationSeconds || 120));
  let spec = generated.spec;
  if (!spec || !Array.isArray(spec.scenes) || spec.scenes.length < 3) {
    throw new Error('Storyboard generator returned an invalid scene list.');
  }
  // Guarantee a visible two-person cast even for deterministic fallback storyboards.
  spec.scenes = spec.scenes.map((scene) => {
    const cast = Array.isArray(scene.cast) ? [...scene.cast] : [];
    if (spec.characters.length >= 2 && cast.length === 1) {
      const first = cast[0];
      const secondCharacter = spec.characters.find((character) => character.ref !== first.ref) || spec.characters[1];
      cast.push({
        ref: secondCharacter.ref, action: 'think', expression: 'confused',
        x: Number(first.x) < 500 ? 720 : 280, y: first.y ?? 810,
        scale: 0.9, speaking: false,
      });
    }
    const beats = Array.isArray(scene.beats) ? [...scene.beats] : [];
    const separatedCast = separateCastMembers(cast, beats);
    cast.splice(0, cast.length, ...separatedCast.cast);
    beats.splice(0, beats.length, ...separatedCast.beats);
    for (let memberIndex = 0; memberIndex < cast.length; memberIndex++) {
      const member = cast[memberIndex];
      const memberBeats = beats.filter((beat) => beat.ref === member.ref);
      const direction = Number(member.x) < 500 ? 1 : -1;
      const movedX = Math.max(130, Math.min(870, Number(member.x || 500) + direction * 70));
      if (!memberBeats.some((beat) => Number(beat.at) <= 2.5)) {
        beats.push({ at: 1.5, ref: member.ref, action: 'walk', expression: 'happy', x: movedX, y: member.y ?? 810 });
      }
      if (!memberBeats.some((beat) => Number(beat.at) >= 3.5)) {
        beats.push({
          at: 4.2, ref: member.ref, action: memberIndex % 2 === 0 ? 'point' : 'shrug',
          expression: memberIndex % 2 === 0 ? 'proud' : 'surprised',
          x: Number(member.x || 500), y: member.y ?? 810,
        });
      }
    }
    beats.sort((a, b) => Number(a.at) - Number(b.at));
    return { ...scene, cast, beats: beats.slice(0, 12), dialogueTurns: createDialogueTurns({ ...scene, cast }, cast.map((member) => member.ref)) };
  });
  spec = await attachVisualAssets(spec, subject);
  const knowledgeAssetId = await ensureKnowledgeAsset(project, spec, subject);
  assertLease(job);
  const { error } = await supabase.from('cartoon_projects').update({
    title: spec.title || project.title, knowledge_asset_id: knowledgeAssetId,
    raw_script: spec, spec, status: 'narrating', stage: 'narrating',
    stage_message: generated.usedFallback ? 'Storyboard ready using safe template fallback.' : 'Storyboard ready.',
    updated_at: new Date().toISOString(),
  }).eq('id', project.id);
  if (error) throw new Error('Could not save storyboard: ' + error.message);
  if (generated.error) log('storyboard provider fallback:', generated.error.slice(0, 400));
  return { spec, knowledgeAssetId, subject };
}
async function narrateScenes(job, project, spec) {
  const existing = project.narration && typeof project.narration === 'object' ? { ...project.narration } : {};
  const workDir = path.join(tmpdir(), 'sba-cartoon', job.id);
  await mkdir(workDir, { recursive: true });
  for (let i = 0; i < spec.scenes.length; i++) {
    assertLease(job);
    const scene = spec.scenes[i];
    const dialogueTurns = createDialogueTurns(scene, (scene.cast || []).map((member) => member.ref));
    scene.dialogueTurns = dialogueTurns;
    const savedSegments = existing[scene.id]?.dialogueSegments || [];
    const plannedVoices = dialogueTurns.map((turn) => {
      const characterIndex = spec.characters.findIndex((character) => character.ref === turn.speakerRef);
      const character = spec.characters.find((item) => item.ref === turn.speakerRef) || {};
      return voiceForCharacter(character, Math.max(0, characterIndex));
    });
    if (savedSegments.length === dialogueTurns.length && savedSegments.every((segment, index) =>
      segment.text === dialogueTurns[index].text && segment.speakerRef === dialogueTurns[index].speakerRef &&
      segment.voice === plannedVoices[index])) continue;
    const segments = [];
    let cursor = 0;
    for (let turnIndex = 0; turnIndex < dialogueTurns.length; turnIndex++) {
      assertLease(job);
      const turn = dialogueTurns[turnIndex];
      await setStage(job, 'narrating', 15 + ((i + turnIndex / dialogueTurns.length) / spec.scenes.length) * 48,
        `Narrating scene ${i + 1}/${spec.scenes.length}, dialogue ${turnIndex + 1}/${dialogueTurns.length}`);
      const speakerIndex = Math.max(0, spec.characters.findIndex((character) => character.ref === turn.speakerRef));
      const character = spec.characters.find((item) => item.ref === turn.speakerRef) || {};
      const voice = voiceForCharacter(character, speakerIndex);
      const raw = await synthesizeLine(turn.text, voice, turn.emotion || 'neutral');
      const source = Buffer.isBuffer(raw) ? raw : Buffer.from(raw);
      const normalized = normalizeAudio(source, getAudioMimeType(source));
      const buffer = normalized.buffer;
      const mimeType = normalized.mimeType || getAudioMimeType(buffer);
      const ext = mimeType === 'audio/wav' ? 'wav' : getAudioExtension(buffer);
      const segmentId = `${scene.id}-turn-${turnIndex + 1}`;
      const localFile = path.join(workDir, `${segmentId}.${ext}`);
      const storagePath = `audio/cartoon/${project.id}/${segmentId}.${ext}`;
      await writeFile(localFile, buffer);
      const durationSeconds = await probeDuration(localFile, turn.text, buffer);
      const storedAudio = await uploadStoredAsset({ supabase, bucket: AUDIO_BUCKET, storagePath, buffer, contentType: mimeType });
      segments.push({
        speakerRef: turn.speakerRef, voice, text: turn.text, audioUrl: storedAudio.url, storagePath,
        startSeconds: Number(cursor.toFixed(3)), durationSeconds: Number(durationSeconds.toFixed(3)),
        words: wordsFor(turn.text, durationSeconds, 0),
      });
      cursor += durationSeconds + 0.12;
    }
    existing[scene.id] = {
      sceneId: scene.id, audioUrl: segments[0]?.audioUrl || null,
      durationSeconds: Number(Math.max(0.5, cursor - (segments.length ? 0.12 : 0)).toFixed(3)),
      words: [], dialogueSegments: segments,
    };
    assertLease(job);
    const { error: saveError } = await supabase.from('cartoon_projects')
      .update({ narration: existing, spec, updated_at: new Date().toISOString() }).eq('id', project.id);
    if (saveError) throw new Error('Could not checkpoint dialogue narration: ' + saveError.message);
  }
  await rm(workDir, { recursive: true, force: true }).catch(() => {});
  return existing;
}
function stableAudioSeed(value) {
  let hash = 2166136261;
  for (const char of String(value || 'cartoon')) {
    hash ^= char.charCodeAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}
async function uploadCartoonAudio(buffer, storagePath, contentType) {
  const stored = await uploadStoredAsset({ supabase, bucket: AUDIO_BUCKET, storagePath: `audio/cartoon/${storagePath}`, buffer, contentType });
  return stored.url;
}
async function encodeCartoonMusicMp3(wavBuffer, workDir, projectId) {
  const wavPath = path.join(workDir, `${projectId}-music.wav`);
  const mp3Path = path.join(workDir, `${projectId}-music.mp3`);
  await writeFile(wavPath, wavBuffer);
  await new Promise((resolve, reject) => {
    const child = spawn('ffmpeg', ['-y', '-v', 'error', '-i', wavPath, '-codec:a', 'libmp3lame', '-b:a', '96k', '-ar', '44100', mp3Path]);
    let stderr = '';
    child.stderr.on('data', (chunk) => { stderr += chunk.toString(); });
    child.on('error', reject);
    child.on('close', (code) => code === 0 ? resolve() : reject(new Error(`ffmpeg music encode failed: ${stderr.slice(-500)}`)));
  });
  const encoded = await readFile(mp3Path);
  await rm(wavPath, { force: true }).catch(() => {});
  await rm(mp3Path, { force: true }).catch(() => {});
  return encoded;
}
async function prepareCartoonAudio(job, project) {
  const spec = project.spec;
  const narration = project.narration || {};
  const musicStyle = spec.music === 'none' ? null : (({ happy: 'bright', calm: 'chill', curious: 'cinematic' })[spec.music] || 'bright');
  const durations = spec.scenes.map((scene) => 0.8 + Math.max(0.5, Number(narration[scene.id]?.durationSeconds || countWords(scene.narration) / 2.6)));
  const totalDuration = durations.reduce((sum, duration) => sum + duration, 0);
  const narrationWindows = [];
  let cursor = 0;
  for (let i = 0; i < spec.scenes.length; i++) {
    const spoken = Math.max(0.5, Number(narration[spec.scenes[i].id]?.durationSeconds || countWords(spec.scenes[i].narration) / 2.6));
    narrationWindows.push({ start: cursor + 0.35, end: cursor + 0.35 + spoken });
    cursor += durations[i];
  }
  const workDir = path.join(tmpdir(), `sba-cartoon-audio-${project.id}`);
  await mkdir(workDir, { recursive: true });
  const audio = { sfx: {} };
  const seed = stableAudioSeed(project.id);
  if (musicStyle) {
    await setStage(job, 'audio', 64, 'Composing an original music bed and balancing narration...');
    const timingScenes = spec.scenes.map((scene, index) => ({ durationSeconds: durations[index], isOutro: index === spec.scenes.length - 1 }));
    const musicPlan = buildMusicPlan({
      direction: { id: project.id, musicKit: musicStyle },
      scenes: timingScenes, seed, totalDuration, overrideStyle: musicStyle,
    });
    const music = renderMusicBed({ musicPlan, totalDuration, narrationWindows, seed });
    try {
      const analysisPath = path.join(workDir, `${project.id}-music-analysis.wav`);
      await writeFile(analysisPath, music.wav);
      const analysis = await analyseAudioFile(analysisPath);
      await rm(analysisPath, { force: true }).catch(() => {});
      if (analysis) audio.musicReactivity = buildMusicReactiveEvents(analysis, { durationSeconds: music.durationSeconds, fps: 30 });
    } catch (error) {
      log('music-reactive analysis unavailable; continuing without visual sync:', error.message);
    }
    const mp3 = await encodeCartoonMusicMp3(music.wav, workDir, project.id);
    const musicPath = `audio/${project.id}/music-bed.mp3`;
    audio.musicUrl = await uploadCartoonAudio(mp3, musicPath, 'audio/mpeg');
    log('procedural music bed ready:', `${music.durationSeconds.toFixed(1)}s`, `${(mp3.length / 1024).toFixed(0)}KB`);
  }
  const cues = spec.scenes.flatMap((scene) => (scene.sfx || []).map((cue, cueIndex) => ({ scene, cue, cueIndex })));
  if (cues.length) {
    await setStage(job, 'audio', 67, 'Synthesizing scene sound effects...');
    const kinds = [...new Set(cues.map(({ cue }) => cue.type))];
    const kit = buildSfxKit(kinds, seed ^ 0x5f3);
    const uploaded = new Map();
    for (const { scene, cue, cueIndex } of cues) {
      assertLease(job);
      const sound = kit[cue.type];
      if (!sound) continue;
      const key = cue.type;
      let url = uploaded.get(key);
      if (!url) {
        const storagePath = `audio/${project.id}/sfx/${cue.type}.wav`;
        url = await uploadCartoonAudio(sound.buffer, storagePath, 'audio/wav');
        uploaded.set(key, url);
      }
      (audio.sfx[scene.id] ||= []).push({
        type: cue.type, url, at: cue.at, strength: cue.strength,
        durationSeconds: sound.durationSeconds, cueIndex,
      });
    }
    // Preserve cue order so the Remotion scene can match each authored cue.
    for (const scene of spec.scenes) {
      const sceneIndex = spec.scenes.indexOf(scene);
      const maxAt = Math.max(0, (durations[sceneIndex] || 1) - 0.2);
      audio.sfx[scene.id] = (scene.sfx || []).map((cue) => {
        const sound = kit[cue.type];
        return sound ? {
          type: cue.type, url: uploaded.get(cue.type),
          at: Math.max(0, Math.min(Number(cue.at) || 0, maxAt)),
          strength: cue.strength, durationSeconds: sound.durationSeconds,
        } : null;
      }).filter(Boolean);
    }
  }
  await rm(workDir, { recursive: true, force: true }).catch(() => {});
  return audio;
}
async function renderVideo(job, project) {
  if (!project.spec) throw new Error('Project has no storyboard to render.');
  const orientation = project.orientation || '9:16';
  const dims = orientation === '16:9' ? { width: 1920, height: 1080 } :
    orientation === '1:1' ? { width: 1080, height: 1080 } : { width: 1080, height: 1920 };
  const audio = await prepareCartoonAudio(job, project);
  assertLease(job);
  const inputProps = {
    spec: project.spec,
    narration: project.narration || {},
    orientation,
    subtitles: project.subtitles !== false,
    brandLine: 'Shiney Brain Academy',
    audio,
    musicReactivity: audio.musicReactivity || null,
  };
  const outDir = path.join(tmpdir(), 'sba-cartoon-render');
  await mkdir(outDir, { recursive: true });
  const outputLocation = path.join(outDir, `${project.id}.mp4`);
  await setStage(job, 'rendering', 70, 'Bundling the Cartoon composition...');
  const { bundle } = await import('@remotion/bundler');
  const { selectComposition, renderMedia } = await import('@remotion/renderer');
  const entryPoint = path.join(REPO_ROOT, 'remotion', 'index.js');
  const serveUrl = await bundle({ entryPoint });
  assertLease(job);
  const composition = await selectComposition({
    serveUrl, id: 'CartoonVideo', inputProps,
    timeoutInMilliseconds: 120000,
  });
  await supabase.from('cartoon_projects').update({
    status: 'rendering', stage: 'rendering', stage_message: 'Rendering animated scenes...',
    updated_at: new Date().toISOString(),
  }).eq('id', project.id);
  await setStage(job, 'rendering', 76, 'Rendering animated scenes...');
  let lastProgressWrite = 0;
  await renderMedia({
    composition: { ...composition, width: dims.width, height: dims.height },
    serveUrl, codec: 'h264', outputLocation, inputProps,
    concurrency: Math.max(1, Math.min(4, Number(process.env.CARTOON_RENDER_CONCURRENCY || 2))),
    onProgress: ({ progress }) => {
      const now = Date.now();
      if (now - lastProgressWrite < 2500 && progress < 1) return;
      lastProgressWrite = now;
      const value = 76 + Math.round(progress * 18);
      setStage(job, 'rendering', value, `Rendering cartoon video: ${Math.round(progress * 100)}%`).catch(err => log('progress update failed:', err.message));
    },
  });
  assertLease(job);
  const buffer = await readFile(outputLocation);
  if (!buffer.length) throw new Error('Remotion produced an empty MP4.');
  return { outputLocation, buffer, durationSeconds: composition.durationInFrames / composition.fps, dimensions: dims };
}
async function registerVideo(job, project, rendered) {
  if (!project.knowledge_asset_id) throw new Error('Project is missing its Knowledge Asset link.');
  const maxVideoBytes = Math.max(1, Number(process.env.CARTOON_MAX_VIDEO_BYTES || 50 * 1024 * 1024));
  if (rendered.buffer.length > maxVideoBytes) {
    const actualMiB = (rendered.buffer.length / (1024 * 1024)).toFixed(1);
    const limitMiB = (maxVideoBytes / (1024 * 1024)).toFixed(1);
    throw new Error(`Rendered cartoon is ${actualMiB} MiB, exceeding the configured ${limitMiB} MiB upload limit. Reduce the target duration/bitrate or raise the lesson-videos bucket limit before retrying.`);
  }
  await setStage(job, 'uploading', 96, 'Uploading the video and registering it in the SBA content library...');
  const slug = String(project.title || 'cartoon').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'cartoon';
  const storagePath = `cartoon/${project.id}/${slug}.mp4`;
  const stored = await uploadFinalVideo({ supabase, bucket: VIDEO_BUCKET, storagePath, buffer: rendered.buffer });
  const videoUrl = stored.videoUrl;

  assertLease(job);
  const metadata = {
    engine: 'cartoon-studio', cartoon_project_id: project.id, cartoon_job_id: job.id,
    title: project.title, caption: project.spec?.caption || '', description: project.spec?.description || '',
    hashtags: project.spec?.hashtags || [], video_url: videoUrl, video_storage_path: storagePath, storage_provider: stored.provider,
    durationSeconds: rendered.durationSeconds, orientation: project.orientation, mime: 'video/mp4',
    rendered_at: new Date().toISOString(),
  };
  let assetId = project.content_asset_id || null;
  if (!assetId) {
    const { data: existing, error } = await supabase.from('content_assets').select('id')
      .contains('metadata', { cartoon_project_id: project.id }).limit(1).maybeSingle();
    if (error) throw new Error('Content asset recovery lookup failed: ' + error.message);
    assetId = existing?.id || null;
  }
  if (assetId) {
    const { error } = await supabase.from('content_assets').update({
      title: project.title, body: metadata.caption, metadata, asset_type: 'creator_video',
      format: 'video', status: 'draft',
    }).eq('id', assetId);
    if (error) throw new Error('Content asset update failed: ' + error.message);
  } else {
    const { data, error } = await supabase.from('content_assets').insert({
      knowledge_asset_id: project.knowledge_asset_id, asset_type: 'creator_video',
      format: 'video', title: project.title, body: metadata.caption,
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
    const { data: found, error } = await supabase.from('media_files').select('id')
      .eq('content_asset_id', assetId).eq('media_type', 'video').eq('role', 'primary').maybeSingle();
    if (error) throw new Error('Media recovery lookup failed: ' + error.message);
    mediaId = found?.id || null;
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
  const { error: projectError } = await supabase.from('cartoon_projects').update({
    status: 'ready', stage: 'done', progress: 100, stage_message: 'Cartoon video is ready.',
    video_url: videoUrl, video_storage_path: storagePath, storage_provider: stored.provider,
    video_size_bytes: rendered.buffer.length, duration_seconds: rendered.durationSeconds,
    content_asset_id: assetId, media_file_id: mediaId, error_message: null,
    updated_at: new Date().toISOString(),
  }).eq('id', project.id);
  if (projectError) throw new Error('Could not mark project ready: ' + projectError.message);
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
    if (job.job_type === 'script') {
      const generated = await makeStoryboard(job, project);
      project = { ...project, spec: generated.spec, knowledge_asset_id: generated.knowledgeAssetId, status: 'narrating' };
      const narration = await narrateScenes(job, project, generated.spec);
      assertLease(job);
      const { error } = await supabase.from('cartoon_projects').update({
        narration, status: 'cast_ready', stage: 'done', progress: 100,
        stage_message: 'Storyboard and narration ready for review.',
        updated_at: new Date().toISOString(),
      }).eq('id', project.id);
      if (error) throw new Error('Could not finish script and narration: ' + error.message);
    } else if (job.job_type === 'narrate') {
      if (!project.spec) throw new Error('Project has no storyboard.');
      const narration = await narrateScenes(job, project, project.spec);
      assertLease(job);
      await supabase.from('cartoon_projects').update({
        narration, status: 'cast_ready', stage: 'done', progress: 100,
        stage_message: 'Narration ready.', updated_at: new Date().toISOString(),
      }).eq('id', project.id);
    } else if (job.job_type === 'render') {
      if (!project.knowledge_asset_id) {
        const subject = 'General';
        const id = await ensureKnowledgeAsset(project, project.spec, subject);
        await supabase.from('cartoon_projects').update({ knowledge_asset_id: id }).eq('id', project.id);
        project.knowledge_asset_id = id;
      }
      const rendered = await renderVideo(job, project);
      assertLease(job);
      const saved = await registerVideo(job, project, rendered);
      await rm(rendered.outputLocation, { force: true }).catch(() => {});
      log('render complete:', saved.videoUrl);
    } else {
      throw new Error('Unsupported Cartoon job type: ' + job.job_type);
    }
    assertLease(job);
    const { data: completedJob, error: completeError } = await supabase.from('cartoon_jobs').update({
      status: 'completed', stage: 'done', progress: 100, stage_message: 'Completed',
      result: { completedAt: new Date().toISOString() }, completed_at: new Date().toISOString(),
      claim_token: null, worker_id: null, claimed_at: null, heartbeat_at: null,
      updated_at: new Date().toISOString(),
    }).eq('id', job.id).eq('claim_token', job.claim_token).select('id').maybeSingle();
    if (completeError) throw new Error('Could not mark job completed: ' + completeError.message);
    if (!completedJob) throw new Error('Cartoon job lease was lost before completion could be recorded.');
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
  const { data, error } = await supabase.rpc('claim_cartoon_job', { p_worker_id: WORKER_ID });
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
    const result = await tick().catch(error => { log('tick failed:', error.message); return 'error'; });
    if (result !== 'processed') break;
    count++;
  }
  log('run-once finished:', count, 'job(s)');
  if (lastClaimError) {
    console.error('[cartoon-worker] exiting non-zero because the queue claim failed:', lastClaimError);
    process.exit(1);
  }
  process.exit(0);
}
async function loop() {
  if (stopping) return;
  await tick().catch(error => log('tick failed:', error.message));
  if (!stopping) setTimeout(loop, POLL_MS);
}
process.on('SIGINT', () => { stopping = true; log('stopping after current job'); });
process.on('SIGTERM', () => { stopping = true; log('stopping after current job'); });
log(WORKER_ID, 'polling every', POLL_MS, 'ms');
if (RUN_ONCE) runOnce();
else loop();
