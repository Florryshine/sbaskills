/* ============================================================
 * Narration — TTS synthesis per scene, word-level timing,
 * caption chunking, and timeline assembly with master audio.
 * ============================================================ */
'use strict';
const { execFile } = require('child_process');
const { promisify } = require('util');
const execFileP = promisify(execFile);
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const ZAI = 'z-ai';

function tts(text, outPath, voice, speed) {
  const run = () => new Promise((resolve, reject) => {
    execFileP(ZAI, ['tts', '-i', text, '-o', outPath, '-v', voice || 'tongtong', '-s', String(speed || 1.0), '-f', 'wav'],
      { maxBuffer: 20 * 1024 * 1024, timeout: 180000 })
      .then(() => resolve(fs.existsSync(outPath)))
      .catch(reject);
  });
  // retry with long backoff for 429 rate limits, short for transient failures
  return (async () => {
    let lastErr = null;
    const waits429 = [15000, 30000, 45000, 60000, 60000, 60000, 90000];
    for (let attempt = 0; attempt <= waits429.length; attempt++) {
      try {
        const ok = await run();
        if (ok) return true;
        lastErr = new Error('tts output missing');
      } catch (e) { lastErr = e; }
      if (attempt === waits429.length) break;
      const is429 = /429|Too many/i.test(String(lastErr && lastErr.message));
      const wait = is429 ? waits429[attempt] : (attempt + 1) * 3000;
      await new Promise(r => setTimeout(r, wait));
    }
    throw lastErr || new Error('tts failed');
  })();
}

async function audioDuration(file) {
  try {
    const { stdout } = await execFileP('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]);
    return parseFloat(stdout.trim());
  } catch (e) { return 0; }
}

/* ---------- word timing (proportional with punctuation pauses) ---------- */
function tokenize(narration) {
  const out = [];
  const re = /([\w'\-]+)([.,;:!?—-]*)/g;
  let m;
  while ((m = re.exec(narration)) !== null) {
    if (!m[1]) continue;
    out.push({ w: m[1], punct: m[2] || '' });
  }
  return out;
}

function wordTimings(narration, duration, offset) {
  const toks = tokenize(narration);
  if (!toks.length) return [];
  const PAUSE = { ',': 0.22, ';': 0.26, ':': 0.24, '.': 0.30, '!': 0.32, '?': 0.32, '—': 0.20, '-': 0.06 };
  let totalWeight = 0;
  const weights = toks.map(tk => {
    let w = tk.w.length + 1.6;
    for (const ch of tk.punct) w += (PAUSE[ch] || 0.10);
    totalWeight += w;
    return w;
  });
  const scale = duration / totalWeight;
  let t = offset;
  return toks.map((tk, i) => {
    const start = t;
    t += weights[i] * scale;
    let end = t;
    if (tk.punct) { // slight tail from the pause
      let pauseW = 0;
      for (const ch of tk.punct) pauseW += (PAUSE[ch] || 0.10);
      t -= pauseW * scale * 0.15; // small part of pause is silence after the word
      end = t + pauseW * scale * 0.1;
    }
    return { w: tk.w, punct: tk.punct || '', start, end };
  });
}

/* ---------- caption chunks (shorts style: 1-5 words) ---------- */
const STOPWORDS = new Set(['the', 'a', 'an', 'of', 'and', 'to', 'in', 'is', 'are', 'it', 'its', 'that', 'this', 'with', 'for', 'on', 'as', 'at', 'or', 'be', 'was', 'were', 'your', 'you', 'we', 'they', 'his', 'her', 'their', 'into']);

function captionChunks(words, maxWords = 5) {
  if (!words.length) return [];
  const chunks = [];
  let cur = [], curStart = words[0].start, curEnd = words[0].end;
  for (let i = 0; i < words.length; i++) {
    const wd = words[i];
    cur.push(wd.w);
    curEnd = wd.end;
    const next = words[i + 1];
    let shouldBreak =
      cur.length >= maxWords ||
      (next && (next.start - wd.end) > 0.16) ||
      /[.!?]/.test(wd.punct || '') ||
      (/[,:]$/.test(wd.punct || '') && cur.length >= 2);
    // avoid orphan stopwords at chunk end ("the", "of", "to" …)
    if (shouldBreak && next && STOPWORDS.has(wd.w.toLowerCase()) && cur.length > 1) shouldBreak = false;
    if (shouldBreak || !next) {
      chunks.push({ text: cur.join(' '), start: curStart, end: Math.max(curEnd, curStart + 0.30) });
      cur = [];
      if (next) curStart = next.start;
    }
  }
  // enforce min duration + merge tiny tails
  for (let i = 0; i < chunks.length - 1; i++) {
    if (chunks[i].end - chunks[i].start < 0.28) {
      chunks[i + 1].start = Math.min(chunks[i + 1].start, chunks[i].start);
      chunks.splice(i, 1); i--;
    }
  }
  return chunks;
}

/* ---------- build timeline ---------- */
const FPS = 30;

async function buildTimeline(project, log) {
  const fmt = project.format || '9:16';
  const sizes = { '9:16': [1080, 1920], '16:9': [1920, 1080], '1:1': [1080, 1080] };
  const [W, H] = sizes[fmt] || sizes['9:16'];

  // title card scene
  const titleDur = 1.35;
  const gap = 0.42;
  const scenes = [];
  // opening title card (no narration; presenter waves)
  scenes.push({
    id: 'title', role: 'title', narration: '',
    imageIndex: project.images && project.images.length ? 0 : null,
    label: null, gesture: 'wave', highlight: 'both',
    start: 0, end: titleDur + gap * 0.4, words: [], captions: [], audioFile: null
  });
  let t = titleDur + gap * 0.4;

  const audioFiles = [];
  for (let i = 0; i < project.scenes.length; i++) {
    const s = project.scenes[i];
    const audio = s.audioFile && fs.existsSync(s.audioFile) ? s.audioFile : null;
    let dur = audio ? await audioDuration(audio) : estimateSpeech(s.narration);
    if (!dur || dur < 0.4) dur = estimateSpeech(s.narration);
    const start = t;
    const end = start + dur;
    const words = wordTimings(s.narration, dur, start);
    scenes.push({
      id: s.id, role: s.role, narration: s.narration,
      imageIndex: s.imageIndex, label: s.label, gesture: s.gesture, highlight: s.highlight,
      start, end: end + 0.12, words, captions: captionChunks(words),
      audioFile: audio
    });
    if (audio) audioFiles.push({ file: audio, at: start });
    t = end + gap;
  }
  const duration = t + 1.15; // outro tail

  return {
    fps: FPS, W, H, duration,
    scenes, audioFiles,
    generatedAt: new Date().toISOString()
  };
}

function estimateSpeech(text) {
  const toks = tokenize(text);
  let w = 0;
  for (const tk of toks) {
    w += tk.w.length + 1.6;
    for (const ch of tk.punct) w += { ',': 0.22, '.': 0.30, '!': 0.32, '?': 0.32, ';': 0.26, ':': 0.24 }[ch] || 0.1;
  }
  // ~13.5 weight-units per second at speed 1.0 (calibrated against TTS)
  return Math.max(0.8, w / 13.2);
}

/* ---------- master audio assembly ---------- */
async function assembleAudio(timeline, outPath) {
  const inputs = [];
  const filters = [];
  const pads = [];
  timeline.audioFiles.forEach((a, i) => {
    inputs.push('-i', a.file);
    const ms = Math.round(a.at * 1000);
    filters.push(`[${i}:a]aresample=44100,aformat=channel_layouts=stereo,adelay=${ms}|${ms}[a${i}]`);
    pads.push(`[a${i}]`);
  });
  if (!pads.length) return null;
  const filter = filters.join(';') + ';' + `${pads.join('')}amix=inputs=${pads.length}:normalize=0,apad=whole_dur=${timeline.duration}[out]`;
  await execFileP('ffmpeg', ['-y', ...inputs,
    '-filter_complex', filter, '-map', '[out]', '-t', String(timeline.duration),
    '-c:a', 'pcm_s16le', outPath], { maxBuffer: 20 * 1024 * 1024, timeout: 300000 });
  return outPath;
}

/* ---------- per-scene TTS ---------- */
async function synthesizeScenes(project, dir, log) {
  for (const s of project.scenes) {
    const f = path.join(dir, `${s.id}.wav`);
    const ok = await tts(s.narration, f, project.voice, project.speed || 1.0);
    if (!ok) throw new Error('TTS failed for scene ' + s.id);
    s.audioFile = f;
    log && log(`tts: "${s.narration.slice(0, 40)}${s.narration.length > 40 ? '…' : ''}"`);
    await new Promise(r => setTimeout(r, 1500)); // pace calls to stay under rate limits
  }
}

module.exports = { tts, synthesizeScenes, buildTimeline, wordTimings, captionChunks, assembleAudio, audioDuration, estimateSpeech };
