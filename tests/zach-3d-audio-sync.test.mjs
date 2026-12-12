import test from 'node:test';
import assert from 'node:assert/strict';
import { alignZachPlanToAudio } from '../lib/zach-3d/audio-sync.mjs';

const plan = () => ({
  durationSeconds: 60,
  scenes: [
    { id: 'a', start: 0, end: 30, narration: 'Alex lifts the car with one hand.', characters: ['alex'], actions: [{ characterId: 'alex', type: 'lift', targetId: 'car', start: 5, end: 20 }], captions: [], soundEffects: [{ type: 'impact', at: 15, volume: 0.5 }], effects: [{ type: 'sparks', start: 10, end: 20 }] },
    { id: 'b', start: 30, end: 60, narration: 'Maya tells him to stop before someone gets hurt.', characters: ['maya', 'alex'], actions: [], captions: [] },
  ],
});

test('scales scene and action timelines to measured narration duration', () => {
  const aligned = alignZachPlanToAudio(plan(), 20);
  assert.equal(aligned.durationSeconds, 20);
  assert.equal(aligned.scenes[0].start, 0);
  assert.equal(aligned.scenes[1].end, 20);
  assert.ok(aligned.scenes[0].actions[0].end < 20);
});

test('generates short readable captions inside each spoken scene', () => {
  const aligned = alignZachPlanToAudio(plan(), 20);
  for (const scene of aligned.scenes) {
    assert.ok(scene.captions.length > 0);
    for (const caption of scene.captions) {
      assert.ok(caption.start >= scene.start);
      assert.ok(caption.end <= scene.end);
      assert.ok(caption.text.split(/\s+/).length <= 5);
    }
  }
});

test('adds deterministic mouth-animation actions for the current scene speaker only', () => {
  const aligned = alignZachPlanToAudio(plan(), 20);
  assert.ok(aligned.scenes[0].actions.some(action => action.type === 'talk' && action.characterId === 'alex'));
  assert.ok(aligned.scenes[1].actions.some(action => action.type === 'talk' && action.characterId === 'maya'));
});

test('rejects missing or impossible audio durations', () => {
  assert.throws(() => alignZachPlanToAudio(plan(), 0), /audio duration/i);
  assert.throws(() => alignZachPlanToAudio(plan(), 900), /audio duration/i);
});

test('rescales visual and sound effect timestamps with the narration', () => {
  const aligned = alignZachPlanToAudio(plan(), 20);
  assert.ok(aligned.scenes[0].soundEffects[0].at <= aligned.scenes[0].end);
  assert.ok(aligned.scenes[0].effects[0].end <= aligned.scenes[0].end);
});

test('uses measured per-scene voice durations instead of word-count estimates', () => {
  const aligned = alignZachPlanToAudio(plan(), 20, [4, 16]);
  assert.equal(aligned.scenes[0].end, 4);
  assert.equal(aligned.scenes[1].start, 4);
  assert.equal(aligned.scenes[1].end, 20);
  assert.throws(() => alignZachPlanToAudio(plan(), 20, [3, 10]), /do not match/i);
});
