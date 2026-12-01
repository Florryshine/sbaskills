import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_CHARACTER_CUES,
  normalizeCharacterCues,
  sampleCharacterPose,
  applyCharacterPoseToRig,
} from './character-animation.js';

test('character pose is deterministic for an absolute narration timestamp', () => {
  const first = sampleCharacterPose(5.25, DEFAULT_CHARACTER_CUES, { seed: 3 });
  const second = sampleCharacterPose(5.25, DEFAULT_CHARACTER_CUES, { seed: 3 });
  assert.deepEqual(first, second);
});

test('point cue raises the right arm and directs the gaze', () => {
  const pose = sampleCharacterPose(2, [
    { id: 'point-now', start: 0, end: 4, action: 'point', expression: 'confident', intensity: 1, transition: 0 },
  ]);
  assert.ok(pose.armRight > 0.9);
  assert.ok(pose.lookX > 0.2);
  assert.equal(pose.expression, 'confident');
});

test('cue normalization clamps invalid values and ignores zero-length cues', () => {
  const cues = normalizeCharacterCues([
    { start: -2, end: 3, action: 'not-real', intensity: 4 },
    { start: 5, end: 5, action: 'nod' },
  ], 2);
  assert.equal(cues.length, 1);
  assert.equal(cues[0].start, 0);
  assert.equal(cues[0].end, 2);
  assert.equal(cues[0].action, 'idle');
  assert.equal(cues[0].intensity, 1);
});

test('pose adapter applies rotations and facial morph controls to a mapped rig', () => {
  const rig = {
    bones: { head: { rotation: { x: 0, y: 0, z: 0 } }, rightUpperArm: { rotation: { x: 0, y: 0, z: 0 } } },
    morphTargets: { smile: { value: 0 }, blinkLeft: { value: 0 } },
  };
  const pose = sampleCharacterPose(2, [
    { start: 0, end: 4, action: 'point', expression: 'friendly', intensity: 1, transition: 0 },
  ]);
  assert.equal(applyCharacterPoseToRig(rig, pose), true);
  assert.ok(rig.bones.head.rotation.y > 0);
  assert.ok(rig.bones.rightUpperArm.rotation.z < 0);
  assert.ok(rig.morphTargets.smile.value > 0.5);
});

test('pose adapter safely rejects missing rig input', () => {
  assert.equal(applyCharacterPoseToRig(null, sampleCharacterPose(0)), false);
});
