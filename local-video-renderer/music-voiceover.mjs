// Lyric voice-over for Music Learning videos.
// Builds one spoken clip per lyric line (shared TTS chain), fits each clip to its line window,
// ducks the music under the voice and mixes everything into the song audio.
// A requested voice-over that cannot be produced FAILS the job (never a silently voiceless video),
// unless MUSIC_ALLOW_NO_VOICEOVER=1.
import { execFile as execFileCb } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdir, writeFile, rename } from 'node:fs/promises';
import path from 'node:path';

const execFile = promisify(execFileCb);

export function voiceoverRequested(payload, env = process.env) {
  if (env.MUSIC_DISABLE_VOICEOVER === '1') return false;
  const s = payload?.settings || {};
  if (s.lyricVoiceover === false) return false;
  // In syllable-TTS mode the song itself is voiced; adding a voice-over would double it.
  if (s.vocalMode === 'tts' || payload?.spec?.vocal?.mode === 'tts') return false;
  return true;
}

export function collectLines(timeline) {
  const out = [];
  for (const section of timeline?.sections || []) {
    for (const line of section.lines || []) {
      const text = String(line.text || '').replace(/\s+/g, ' ').trim();
      if (text && Number.isFinite(line.startSec) && Number.isFinite(line.endSec) && line.endSec > line.startSec) {
        out.push({ text, startSec: line.startSec, endSec: line.endSec });
      }
    }
  }
  return out;
}

async function probe(file) {
  const { stdout } = await execFile('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', file]);
  const n = Number(String(stdout).trim());
  if (!Number.isFinite(n) || n <= 0) throw new Error(`Unreadable voice-over clip duration (${path.basename(file)}).`);
  return n;
}

export async function mixLyricVoiceover({ dir, lines, synthesize, extFor = () => 'wav', env = process.env }) {
  if (!lines.length) return { applied: false, reason: 'no lyric lines' };
  const vdir = path.join(dir, 'voiceover'); await mkdir(vdir, { recursive: true });
  const prepared = [];
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    let audio = null, lastError = null;
    for (let attempt = 1; attempt <= 3 && !audio; attempt += 1) {
      try { audio = await synthesize(line.text); }
      catch (e) { lastError = e; if (attempt < 3) await new Promise((r) => setTimeout(r, attempt * 1500)); }
    }
    if (!audio) {
      if (env.MUSIC_ALLOW_NO_VOICEOVER === '1') { console.warn(`[music-voiceover] skipping line ${i + 1}: ${lastError?.message}`); continue; }
      throw new Error(`Lyric voice-over failed for line ${i + 1} ("${line.text.slice(0, 40)}") after 3 attempts: ${String(lastError?.message).slice(0, 200)}. The video was not finished, so it is not marked successful without a voice.`);
    }
    const raw = path.join(vdir, `raw-${i}.${extFor(audio) || 'wav'}`);
    await writeFile(raw, audio);
    const speech = await probe(raw);
    const window = Math.max(0.5, line.endSec - line.startSec);
    // Speed up (never slow down) long lines so they end before the next one starts; cap at 1.35x.
    const tempo = Math.min(1.35, Math.max(1, speech / window));
    const fitted = path.join(vdir, `line-${i}.wav`);
    await execFile('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-i', raw, '-af', `atempo=${tempo.toFixed(3)},aresample=44100`, '-ac', '2', fitted]);
    prepared.push({ file: fitted, delayMs: Math.round(line.startSec * 1000) });
  }
  if (!prepared.length) return { applied: false, reason: 'all lines skipped' };

  const song = path.join(dir, 'audio.wav');
  const instrumental = path.join(dir, 'audio-instrumental.wav');
  await rename(song, instrumental);
  const inputs = ['-i', instrumental, ...prepared.flatMap((p) => ['-i', p.file])];
  const delays = prepared.map((p, i) => `[${i + 1}:a]adelay=${p.delayMs}|${p.delayMs}[v${i}]`).join(';');
  const voiceMix = prepared.map((_, i) => `[v${i}]`).join('') + `amix=inputs=${prepared.length}:normalize=0:dropout_transition=0,volume=1.6[vo]`;
  const filter = `${delays};${voiceMix};[vo]asplit=2[vo1][vo2];[0:a][vo1]sidechaincompress=threshold=0.03:ratio=10:attack=10:release=400[ducked];[ducked][vo2]amix=inputs=2:duration=first:normalize=0[out]`;
  await execFile('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...inputs, '-filter_complex', filter, '-map', '[out]', '-ar', '44100', '-ac', '2', song], { maxBuffer: 20 * 1024 * 1024 });
  return { applied: true, lines: prepared.length, total: lines.length };
}
