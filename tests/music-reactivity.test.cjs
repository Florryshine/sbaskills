'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { buildMusicReactiveEvents } = require('../lib/music-intelligence/reactivity.cjs');

test('builds bounded beat, downbeat, section and energy events in chronological order', () => {
  const result = buildMusicReactiveEvents({
    beat_times: [0, 0.5, 1, 1.5, 2],
    downbeats: { times: [0, 2], confidence: 0.9 },
    sections: [{ start_sec: 0, end_sec: 2 }, { start_sec: 2, end_sec: 4 }],
    energy_envelope: [{ time_sec: 0, normalized: 0.2 }, { time_sec: 0.25, normalized: 0.8 }],
  }, { durationSeconds: 4, fps: 30 });
  assert.equal(result.version, 1);
  assert.equal(result.events.filter((event) => event.type === 'beat').length, 5);
  assert.equal(result.events.filter((event) => event.type === 'downbeat').length, 2);
  assert.equal(result.events.filter((event) => event.type === 'section').length, 2);
  assert.equal(result.events[0].frame, 0);
  assert.ok(result.events.every((event, index, all) => index === 0 || event.frame >= all[index - 1].frame));
  assert.equal(result.energy.length, 2);
});

test('rejects malformed, negative, duplicate and out-of-duration events', () => {
  const result = buildMusicReactiveEvents({
    beat_times: [-1, 0, 0.001, 1, 9, '2'],
    downbeats: { times: [0, 9], confidence: 0.9 },
    sections: [{ start_sec: -1, end_sec: 0.5 }],
    energy_envelope: [{ time_sec: -1, normalized: 0.5 }, { time_sec: 1, normalized: 2 }],
  }, { durationSeconds: 3, fps: 24 });
  assert.deepEqual(result.events.filter((event) => event.type === 'beat').map((event) => event.timeSec), [0, 1]);
  assert.equal(result.events.some((event) => event.timeSec > 3), false);
  assert.equal(result.energy[0].value, 1);
});

test('returns no fabricated events when analysis is missing', () => {
  const result = buildMusicReactiveEvents(null, { durationSeconds: 5, fps: 30 });
  assert.deepEqual(result.events, []);
  assert.deepEqual(result.energy, []);
});

test('uses safe defaults and caps event counts', () => {
  const result = buildMusicReactiveEvents({
    beat_times: Array.from({ length: 5000 }, (_, i) => i * 0.25),
    energy_envelope: Array.from({ length: 5000 }, (_, i) => ({ time_sec: i * 0.1, normalized: 0.4 })),
  }, { durationSeconds: 1000 });
  assert.ok(result.events.length <= 2048);
  assert.ok(result.energy.length <= 1024);
  assert.equal(result.fps, 30);
});
