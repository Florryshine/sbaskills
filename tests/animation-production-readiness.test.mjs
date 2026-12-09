import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ANIMATION_ENGINE_IDS,
  REQUIRED_PRODUCTION_STAGES,
  evaluateProductionReadiness,
  assertProductionReady,
} from '../lib/story-animation/production/readiness.mjs';

function completeEvidence() {
  return Object.fromEntries(REQUIRED_PRODUCTION_STAGES.map((stage) => [
    stage,
    { status: 'passed', proof: `verified:${stage}` },
  ]));
}

test('all three independent engines are recognised by the production gate', () => {
  assert.deepEqual(ANIMATION_ENGINE_IDS, ['story-motion', 'stick-figure', 'zach-3d']);
});

test('preview-only or absent evidence never passes production readiness', () => {
  for (const engine of ANIMATION_ENGINE_IDS) {
    const result = evaluateProductionReadiness(engine, {});
    assert.equal(result.productionReady, false);
    assert.deepEqual(result.missingStages, [...REQUIRED_PRODUCTION_STAGES]);
  }
});

test('every production stage requires a passed status and non-empty proof', () => {
  const evidence = completeEvidence();
  evidence['r2-upload'] = { status: 'passed', proof: '' };
  evidence['mp4-export'] = { status: 'preview', proof: 'player preview' };
  const result = evaluateProductionReadiness('stick-figure', evidence);
  assert.equal(result.productionReady, false);
  assert.deepEqual(result.missingStages, ['mp4-export', 'r2-upload']);
});

test('complete evidence passes for one engine without enabling the others', () => {
  const result = assertProductionReady('story-motion', completeEvidence());
  assert.equal(result.productionReady, true);
  assert.deepEqual(result.missingStages, []);
  assert.equal(evaluateProductionReadiness('zach-3d', {}).productionReady, false);
});

test('unsupported engine IDs are rejected', () => {
  assert.throws(() => evaluateProductionReadiness('whiteboard', {}), /Unsupported animation engine/);
});
