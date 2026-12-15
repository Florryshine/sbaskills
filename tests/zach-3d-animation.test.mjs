import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateZachCharacterState } from '../lib/zach-3d/animation.mjs';

const actions = [
  { characterId: 'alex', type: 'walk', start: 0, end: 4 },
  { characterId: 'alex', type: 'point', start: 2, end: 4 },
  { characterId: 'alex', type: 'talk', start: 1, end: 3 },
];

test('character state is deterministic at arbitrary timestamps', () => {
  const first = evaluateZachCharacterState(actions, 'alex', 2.5);
  evaluateZachCharacterState(actions, 'alex', 0.2);
  const second = evaluateZachCharacterState(actions, 'alex', 2.5);
  assert.deepEqual(first, second);
});

test('walking produces a repeatable root path and alternating leg pose', () => {
  const state = evaluateZachCharacterState(actions, 'alex', 1);
  assert.ok(state.position[0] > 0);
  assert.notDeepEqual(state.pose.lHip, [0, 0, 0]);
  assert.notDeepEqual(state.pose.rHip, [0, 0, 0]);
});

test('only the character assigned to a speaking action gets mouth movement', () => {
  assert.ok(evaluateZachCharacterState(actions, 'alex', 2).mouth > 0);
  assert.equal(evaluateZachCharacterState(actions, 'maya', 2).mouth, 0);
});

test('gesture actions produce stable upper-body poses', () => {
  const state = evaluateZachCharacterState(actions, 'alex', 3);
  assert.notDeepEqual(state.pose.rSh, [0, 0, 0]);
  assert.ok(state.expression);
});

test('out-of-range and unknown actions fail closed', () => {
  assert.throws(() => evaluateZachCharacterState([{ characterId: 'alex', type: 'run-script', start: 0, end: 1 }], 'alex', 0.5), /unsupported action/i);
  assert.throws(() => evaluateZachCharacterState(actions, 'alex', Number.NaN), /timestamp/i);
});

test('completed movement remains at its final position at later timestamps', () => {
  const state = evaluateZachCharacterState([{ characterId: 'alex', type: 'walk', start: 0, end: 4 }], 'alex', 9);
  assert.equal(state.position[0], 1.35);
});

test('supports deterministic fighting and defensive character poses', () => {
  const punch = evaluateZachCharacterState([{ characterId: 'alex', type: 'punch', start: 0, end: 1 }], 'alex', 0.5);
  const block = evaluateZachCharacterState([{ characterId: 'alex', type: 'block', start: 0, end: 1 }], 'alex', 0.5);
  const fight = evaluateZachCharacterState([{ characterId: 'alex', type: 'fight', start: 0, end: 1 }], 'alex', 0.5);
  assert.notDeepEqual(punch.pose.rSh, [0, 0, 0]);
  assert.notDeepEqual(block.pose.lSh, [0, 0, 0]);
  assert.notDeepEqual(fight.pose.lSh, fight.pose.rSh);
});

test('keeps completed sit, fall and hold poses until a stand action occurs', () => {
  const sit = evaluateZachCharacterState([{ characterId: 'alex', type: 'sit', start: 0, end: 1 }], 'alex', 4);
  const fall = evaluateZachCharacterState([{ characterId: 'alex', type: 'fall', start: 0, end: 1 }], 'alex', 4);
  const hold = evaluateZachCharacterState([{ characterId: 'alex', type: 'hold', start: 0, end: 1 }], 'alex', 4);
  const stood = evaluateZachCharacterState([{ characterId: 'alex', type: 'sit', start: 0, end: 1 }, { characterId: 'alex', type: 'stand', start: 2, end: 3 }], 'alex', 4);
  assert.equal(sit.pose.lHip[0], -1.1);
  assert.equal(fall.pose.drop, -0.45);
  assert.equal(hold.pose.lSh[0], -0.8);
  assert.equal(stood.pose.lHip, undefined);
});
