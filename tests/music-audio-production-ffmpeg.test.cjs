'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { mkdtempSync, readFileSync, rmSync } = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { buildTrackFilters } = require('../local-video-renderer/music-audio-production-worker.js');

test('FFmpeg can prepare source stems and produce the stereo master mix', (t) => {
  try {
    execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' });
    execFileSync('ffprobe', ['-version'], { stdio: 'ignore' });
  } catch {
    t.skip('FFmpeg is not installed in this environment');
    return;
  }

  const dir = mkdtempSync(path.join(os.tmpdir(), 'sba-audio-mix-test-'));
  try {
    const sourceA = path.join(dir, 'source-a.wav');
    const sourceB = path.join(dir, 'source-b.wav');
    const stemA = path.join(dir, 'stem-a.wav');
    const stemB = path.join(dir, 'stem-b.wav');
    const master = path.join(dir, 'master.wav');

    for (const [file, frequency] of [[sourceA, '440'], [sourceB, '660']]) {
      execFileSync('ffmpeg', [
        '-hide_banner', '-loglevel', 'error', '-y',
        '-f', 'lavfi', '-i', `sine=frequency=${frequency}:duration=1.2`,
        '-ar', '44100', '-ac', '2', file,
      ]);
    }

    execFileSync('ffmpeg', [
      '-hide_banner', '-loglevel', 'error', '-y', '-i', sourceA,
      '-vn', '-af', buildTrackFilters({
        bpm: 100, gain_db: -3, pan: 0.35, offset_ms: 80, pitch_shift_semitones: 2,
      }, 120).join(','),
      '-ar', '44100', '-ac', '2', '-c:a', 'pcm_s24le', stemA,
    ]);
    execFileSync('ffmpeg', [
      '-hide_banner', '-loglevel', 'error', '-y', '-i', sourceB,
      '-vn', '-af', buildTrackFilters({ gain_db: -2, pan: -0.2 }).join(','),
      '-ar', '44100', '-ac', '2', '-c:a', 'pcm_s24le', stemB,
    ]);

    const filter = '[0:a][1:a]amix=inputs=2:duration=longest:dropout_transition=0:normalize=0,alimiter=limit=0.95';
    execFileSync('ffmpeg', [
      '-hide_banner', '-loglevel', 'error', '-y',
      '-i', stemA, '-i', stemB,
      '-filter_complex', filter,
      '-ar', '44100', '-ac', '2', '-c:a', 'pcm_s24le', master,
    ]);

    const probe = execFileSync('ffprobe', [
      '-v', 'error', '-show_entries', 'format=duration',
      '-of', 'default=nw=1:nk=1', master,
    ]).toString().trim();
    assert.ok(Number(probe) > 1, `expected a valid mixed WAV, got duration ${probe}`);
    assert.equal(readFileSync(master).toString('ascii', 0, 4), 'RIFF');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
