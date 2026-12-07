'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  assertSafeTrack,
  tempoFilters,
  buildTrackFilters,
  parseDetectedBpm,
} = require('../local-video-renderer/music-audio-production-worker.js');

test('accepts only supported SBA source buckets and safe object paths', () => {
  assert.doesNotThrow(() => assertSafeTrack({ bucket: 'music-studio-beats', storage_path: 'originals/beat.wav' }));
  assert.throws(() => assertSafeTrack({ bucket: 'private-bucket', storage_path: 'a.wav' }), /invalid storage/);
  assert.throws(() => assertSafeTrack({ bucket: 'lesson-videos', storage_path: '../secret.wav' }), /invalid storage/);
  assert.throws(() => assertSafeTrack({ bucket: 'lesson-videos', storage_path: '/absolute.wav' }), /invalid storage/);
});

test('splits extreme tempo changes into FFmpeg-supported atempo stages', () => {
  assert.deepEqual(tempoFilters(4), ['atempo=2', 'atempo=2']);
  assert.deepEqual(tempoFilters(0.25), ['atempo=0.5', 'atempo=0.5']);
  assert.deepEqual(tempoFilters(1), []);
});

test('builds a safe stereo track chain with gain, pan, offset and tempo', () => {
  const filters = buildTrackFilters({
    bpm: 100,
    gain_db: -3,
    pan: 0.5,
    offset_ms: 250,
    pitch_shift_semitones: 0,
  }, 120);
  assert.ok(filters.includes('volume=-3.00dB'));
  assert.ok(filters.includes('pan=stereo|c0=0.5000*c0|c1=1.0000*c1'));
  assert.ok(filters.includes('adelay=250|250'));
  assert.ok(filters.includes('atempo=1.2'));
});

test('supports pitch shift while preserving approximate duration', () => {
  const filters = buildTrackFilters({ pitch_shift_semitones: 5 });
  assert.ok(filters.some((filter) => /^asetrate=\d+$/.test(filter)));
  assert.ok(filters.includes('aresample=44100'));
  assert.ok(filters.some((filter) => filter.startsWith('atempo=')));
});

test('parses plausible aubio BPM output and rejects implausible values', () => {
  assert.equal(parseDetectedBpm('BPM: 124.500000'), 124.5);
  assert.equal(parseDetectedBpm('124.500000\\n'), 124.5);
  assert.equal(parseDetectedBpm('BPM: 12.0'), null);
  assert.equal(parseDetectedBpm('no tempo detected'), null);
});
