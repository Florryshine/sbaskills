import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { mixLyricVoiceover, collectLines, voiceoverRequested } from '../local-video-renderer/music-voiceover.mjs';

const ff = (...a) => execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...a]);
import { spawnSync } from 'node:child_process';
function meanVolume(file, start, dur) {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-ss', String(start), '-t', String(dur), '-i', file, '-af', 'volumedetect', '-f', 'null', '-'], { encoding: 'utf8' });
  const m = /mean_volume: (-?[\d.]+|-inf) dB/.exec(r.stderr);
  return m ? (m[1] === '-inf' ? -120 : Number(m[1])) : -120;
}
const sine = (secs) => { const d = mkdtempSync(path.join(tmpdir(), 'sine-')); const f = path.join(d, 's.wav'); ff('-f', 'lavfi', '-i', `sine=frequency=300:duration=${secs}`, '-ar', '24000', '-ac', '1', f); return readFileSync(f); };

test('voiceoverRequested: on by default, off for syllable-TTS mode or when disabled', () => {
  assert.equal(voiceoverRequested({ settings: { vocalMode: 'synth' } }, {}), true);
  assert.equal(voiceoverRequested({ settings: { vocalMode: 'tts' } }, {}), false);
  assert.equal(voiceoverRequested({ settings: { lyricVoiceover: false } }, {}), false);
  assert.equal(voiceoverRequested({ settings: {} }, { MUSIC_DISABLE_VOICEOVER: '1' }), false);
});

test('collectLines reads exact line windows from the engine timeline', () => {
  const lines = collectLines({ sections: [{ lines: [{ text: ' Cells  divide ', startSec: 1, endSec: 3 }, { text: '', startSec: 4, endSec: 5 }, { text: 'Next', startSec: 6, endSec: 6 }] }] });
  assert.deepEqual(lines, [{ text: 'Cells divide', startSec: 1, endSec: 3 }]);
});

test('voice-over is audible at the lyric lines and absent elsewhere; instrumental is preserved', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'mv-'));
  ff('-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=stereo', '-t', '10', path.join(dir, 'audio.wav'));
  const r = await mixLyricVoiceover({ dir, lines: [{ text: 'a', startSec: 1, endSec: 3 }, { text: 'b', startSec: 5, endSec: 6 }], synthesize: async (t) => sine(t === 'a' ? 1.5 : 2.5) });
  assert.equal(r.applied, true); assert.equal(r.lines, 2);
  assert.ok(existsSync(path.join(dir, 'audio-instrumental.wav')));
  const song = path.join(dir, 'audio.wav');
  assert.ok(meanVolume(song, 1.2, 1.0) > -40, 'voice should be audible in line 1 window');
  assert.ok(meanVolume(song, 5.1, 0.7) > -40, 'voice should be audible in line 2 window');
  assert.ok(meanVolume(song, 8, 1.5) < -60, 'no voice after the last line');
});

test('a TTS failure fails the job instead of returning a voiceless song', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'mv-'));
  ff('-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=stereo', '-t', '4', path.join(dir, 'audio.wav'));
  await assert.rejects(mixLyricVoiceover({ dir, lines: [{ text: 'x', startSec: 0.5, endSec: 2 }], synthesize: async () => { throw new Error('quota'); }, env: {} }), /Lyric voice-over failed for line 1/);
  assert.ok(existsSync(path.join(dir, 'audio.wav')), 'original audio untouched on failure');
});
