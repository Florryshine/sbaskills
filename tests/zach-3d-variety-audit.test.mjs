import test from 'node:test';
import assert from 'node:assert/strict';
import { auditZachPlanVariety, repairZachPlanVariety } from '../lib/zach-3d/variety-audit.mjs';
import { validateZachScenePlan } from '../lib/zach-3d/scene-contract.mjs';

const baseCharacter = { id: 'alex', appearance: { gender: 'male', skinTone: 'medium', hair: 'short', outfit: 'shirt' }, voiceId: 'host_b' };
const baseAssets = [
  { id: 'env', type: 'environment', asset: 'city-street' },
  { id: 'ball', type: 'prop', asset: 'ball' },
];

function makeScene(index, start, overrides = {}) {
  const seconds = start === 0 ? 0 : start;
  return {
    id: 'scene-' + index,
    start: seconds,
    end: seconds + 8,
    narration: 'Alex explains another step of the idea clearly.',
    characters: ['alex'],
    environment: 'env',
    props: [],
    actions: [{ characterId: 'alex', type: 'gesture', start: seconds + 0.5, end: seconds + 4 }],
    camera: { position: [0, 1.5, 6], lookAt: [0, 1.2, 0], movement: 'push-in' },
    lighting: 'daylight',
    effects: [],
    captions: [{ text: 'step ' + index, start: seconds + 1, end: seconds + 3 }],
    soundEffects: [],
    transition: 'cut',
    ...overrides,
  };
}

function makePlan(sceneCount, sceneOverrides = []) {
  const scenes = [];
  for (let i = 0; i < sceneCount; i++) scenes.push(makeScene(i, i * 8, sceneOverrides[i] || {}));
  return {
    version: 1, title: 'Variety Test', durationSeconds: sceneCount * 8, aspectRatio: '16:9', fps: 30,
    characters: [baseCharacter], assets: baseAssets, scenes,
  };
}

test('flags heavily repeated camera movement and repairs it deterministically', () => {
  const plan = makePlan(5);
  const audit = auditZachPlanVariety(validateZachScenePlan(plan));
  assert.ok(audit.findings.some(f => f.issue === 'repeated-camera-movement'));
  assert.ok(audit.score < 1);
  const { plan: repaired, applied } = repairZachPlanVariety(plan);
  assert.ok(applied.length >= 2, 'should diversify several scenes, applied=' + JSON.stringify(applied));
  const movements = new Set(repaired.scenes.map(scene => scene.camera.movement));
  assert.ok(movements.size >= 2, 'movements should now vary: ' + [...movements]);
  // narration and timing are untouched
  repaired.scenes.forEach((scene, index) => {
    assert.equal(scene.narration, plan.scenes[index].narration);
    assert.equal(scene.start, plan.scenes[index].start);
    assert.equal(scene.end, plan.scenes[index].end);
  });
  // deterministic: same input repairs the same way
  const again = repairZachPlanVariety(plan);
  assert.deepEqual(again.applied, applied);
});

test('does not mutate plans that already vary enough', () => {
  const varied = makePlan(4, [
    { camera: { position: [0, 1.5, 6], lookAt: [0, 1.2, 0], movement: 'push-in' }, lighting: 'daylight' },
    { camera: { position: [0, 1.5, 6], lookAt: [0, 1.2, 0], movement: 'orbit' }, lighting: 'sunset' },
    { camera: { position: [0, 1.5, 6], lookAt: [0, 1.2, 0], movement: 'pan-left' }, lighting: 'night' },
    { camera: { position: [0, 1.5, 6], lookAt: [0, 1.2, 0], movement: 'handheld' }, lighting: 'dramatic' },
  ]);
  const { applied } = repairZachPlanVariety(varied);
  assert.equal(applied.length, 0);
});

test('flags static stretches where characters barely act', () => {
  const plan = makePlan(2, [
    {},
    { actions: [], narration: 'Alex stands completely still for a very long time without any action at all.' },
  ]);
  const audit = auditZachPlanVariety(validateZachScenePlan(plan));
  assert.ok(audit.findings.some(f => f.issue === 'static-stretch'));
});

test('flags long unbroken environment runs in longer plans', () => {
  const plan = makePlan(6);
  const audit = auditZachPlanVariety(validateZachScenePlan(plan));
  assert.ok(audit.findings.some(f => f.issue === 'long-environment-run'));
});

test('repair output always passes full contract validation', () => {
  const plan = makePlan(5);
  const { plan: repaired } = repairZachPlanVariety(plan);
  const validated = validateZachScenePlan(repaired);
  assert.equal(validated.scenes.length, 5);
});
