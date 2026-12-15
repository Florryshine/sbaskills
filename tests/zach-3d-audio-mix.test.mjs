import test from 'node:test';
import assert from 'node:assert/strict';
import { buildZachAudioBed } from '../lib/zach-3d/audio-mix.mjs';

test('builds deterministic procedural music and SFX from the validated Zach scene plan', () => {
  const plan = {
    scenes: [
      { id: 'a', start: 0, end: 3, soundEffects: [{ type: 'whoosh', at: 1, volume: 0.4 }] },
      { id: 'b', start: 3, end: 6, soundEffects: [{ type: 'impact', at: 4, volume: 0.7 }] },
    ],
  };
  const first = buildZachAudioBed(plan, 6, 99);
  const second = buildZachAudioBed(plan, 6, 99);
  assert.ok(Buffer.isBuffer(first.musicBuffer));
  assert.ok(first.musicBuffer.length > 44);
  assert.equal(first.soundEffects.length, 2);
  assert.deepEqual(first.soundEffects.map(item => [item.type, item.at, item.volume]), second.soundEffects.map(item => [item.type, item.at, item.volume]));
  assert.ok(first.soundEffects.every(item => Buffer.isBuffer(item.buffer)));
});

test('rejects missing scene plans and invalid audio durations', () => {
  assert.throws(() => buildZachAudioBed(null, 6), /scene plan/i);
  assert.throws(() => buildZachAudioBed({ scenes: [] }, 0), /scene plan/i);
});
