'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { matchWordToBeat } = require('../lib/music-intelligence/word-emphasis.cjs');

test('matches a narration word to the nearest measured beat within tolerance', () => {
  const result = matchWordToBeat(1.02, [
    { type: 'beat', timeSec: 0.5, strength: 0.55 },
    { type: 'downbeat', timeSec: 1, strength: 1 },
    { type: 'beat', timeSec: 1.5, strength: 0.55 },
  ]);
  assert.equal(result.matched, true);
  assert.equal(result.type, 'downbeat');
  assert.ok(result.strength > 0.9);
  assert.equal(result.deltaSec, 0.02);
});

test('does not force narration timing onto a distant beat or section marker', () => {
  assert.equal(matchWordToBeat(1.2, [{ type: 'beat', timeSec: 1, strength: 0.55 }]).matched, false);
  assert.equal(matchWordToBeat(1, [{ type: 'section', timeSec: 1, strength: 1 }]).matched, false);
});

test('prefers the nearest event and handles malformed timing safely', () => {
  const result = matchWordToBeat(2, [
    { type: 'beat', timeSec: '2', strength: 0.5 },
    { type: 'beat', timeSec: 2.08, strength: 0.55 },
    { type: 'downbeat', timeSec: 2.11, strength: 1 },
  ], { toleranceSeconds: 0.12 });
  assert.equal(result.matched, true);
  assert.equal(result.type, 'beat');
  assert.equal(result.deltaSec, 0.08);
});

test('returns no match when the analysis is unavailable', () => {
  assert.deepEqual(matchWordToBeat(0.5, null), {
    matched: false, type: null, strength: 0, deltaSec: null,
  });
});
