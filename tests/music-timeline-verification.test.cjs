'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { verifyTimelineAgainstAudio } = require('../lib/music-intelligence/analysis.cjs');

function timeline() {
  return {
    bpm: 120,
    durationSec: 8,
    beatTimes: Array.from({ length: 16 }, (_, i) => i * 0.5),
    sections: [{
      startSec: 0, endSec: 8,
      lines: [{ words: [
        { text: 'Learn', startSec: 0.5, endSec: 1 },
        { text: 'every', startSec: 1.1, endSec: 1.5 },
        { text: 'day', startSec: 1.6, endSec: 2 },
      ] }],
    }],
  };
}

test('reports zero drift for audio matching the authored timeline', () => {
  const result = verifyTimelineAgainstAudio(timeline(), {
    duration_seconds: 8, beat_times: timeline().beatTimes,
    onset_times: [0.5, 1.1, 1.6], rhythm: { confidence: 0.95 },
  });
  assert.equal(result.status, 'verified');
  assert.equal(result.beat_drift.median_ms, 0);
  assert.equal(result.lyric_timing.matched_words, 3);
  assert.equal(result.lyric_timing.coverage, 1);
});

test('reports constant audio offset without mutating authored timeline', () => {
  const authored = timeline();
  const before = JSON.stringify(authored);
  const result = verifyTimelineAgainstAudio(authored, {
    duration_seconds: 8.25,
    beat_times: authored.beatTimes.map((time) => time + 0.25),
    onset_times: [0.75, 1.35, 1.85],
    rhythm: { confidence: 0.95 },
  });
  assert.equal(result.beat_drift.median_ms, 250);
  assert.equal(result.alignment.suggested_visual_offset_ms, 250);
  assert.equal(result.alignment.auto_correction_eligible, true);
  assert.equal(JSON.stringify(authored), before);
});

test('does not recommend correction from weak or insufficient beat analysis', () => {
  const result = verifyTimelineAgainstAudio(timeline(), {
    duration_seconds: 8, beat_times: [0, 0.5, 1],
    onset_times: [], rhythm: { confidence: 0.2 },
  });
  assert.equal(result.alignment.auto_correction_eligible, false);
  assert.equal(result.alignment.suggested_visual_offset_ms, null);
});

test('reports lyric words outside rendered audio duration as uncovered', () => {
  const authored = timeline();
  authored.sections[0].lines[0].words[2].startSec = 9;
  const result = verifyTimelineAgainstAudio(authored, {
    duration_seconds: 8, beat_times: authored.beatTimes,
    onset_times: [0.5, 1.1], rhythm: { confidence: 0.95 },
  });
  assert.equal(result.lyric_timing.total_words, 3);
  assert.equal(result.lyric_timing.within_audio_duration, 2);
  assert.equal(result.lyric_timing.matched_words, 2);
});
