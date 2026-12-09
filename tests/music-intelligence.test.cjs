'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { parseDetectedBpm, parseTimeEvents, summarizeBeatGrid, analyseAudioFile } = require('../lib/music-intelligence/analysis.cjs');

test('parses, sorts and deduplicates Aubio event timestamps', () => {
  assert.deepEqual(parseTimeEvents('0.000000\n0.500000\n0.505000\n1.000000\nnoise\n'), [0, 0.5, 1]);
});

test('rejects negative, non-finite and malformed timestamps', () => {
  assert.deepEqual(parseTimeEvents('-0.2\nNaN\nInfinity\nnot-a-time\n'), []);
});

test('derives BPM and confidence from a stable beat grid', () => {
  const result = summarizeBeatGrid([0, 0.5, 1, 1.5, 2]);
  assert.equal(result.bpm, 120);
  assert.equal(result.confidence, 1);
  assert.equal(result.beat_count, 5);
});

test('does not invent BPM from too few or implausible beat intervals', () => {
  assert.equal(summarizeBeatGrid([0, 0.5]).bpm, null);
  assert.equal(summarizeBeatGrid([0, 2, 4, 6]).bpm, null);
});

test('reports lower confidence for inconsistent beat intervals', () => {
  const result = summarizeBeatGrid([0, 0.5, 1.02, 1.5, 2.1]);
  assert.ok(result.confidence < 1);
  assert.ok(result.confidence >= 0);
});

test('parses plausible BPM values and rejects implausible analyser output', () => {
  assert.equal(parseDetectedBpm('BPM: 124.500000'), 124.5);
  assert.equal(parseDetectedBpm('no tempo detected'), null);
  assert.equal(parseDetectedBpm('BPM: 12.0'), null);
});


test('returns no full-analysis result for an unreadable file instead of throwing', async () => {
  const result = await analyseAudioFile('/tmp/sba-missing-audio-fixture.wav', { timeout: 5000 });
  assert.equal(result, null);
});
