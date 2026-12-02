import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSceneAssetQuery } from '../lib/image-explainer/research.mjs';

test('creates short, subtopic-specific searches rather than repeating the parent subject', () => {
  const subject = 'Human heart';
  assert.equal(buildSceneAssetQuery({
    headline: 'The aorta',
    visual: { asset_search: ['Aorta anatomy'] },
  }, subject), 'aorta anatomy');
  assert.equal(buildSceneAssetQuery({
    headline: 'Vena cava',
    visual: { asset_search: ['Vena cava diagram'] },
  }, subject), 'vena cava diagram');
  assert.equal(buildSceneAssetQuery({
    headline: 'Pulmonary artery',
    visual: { asset_search: [] },
  }, subject), 'pulmonary artery anatomy');
});

test('keeps a parent-subject query when the scene itself explains the parent topic', () => {
  assert.equal(buildSceneAssetQuery({
    headline: 'Heart overview',
    visual: { asset_search: [] },
  }, 'Human heart'), 'heart anatomy');
});

test('does not turn narration sentences into long search queries', () => {
  const query = buildSceneAssetQuery({
    headline: 'Aorta',
    purpose: 'Explain how oxygenated blood leaves the left ventricle',
    narration: 'The aorta carries oxygenated blood from the left ventricle to the rest of the body.',
    visual: { asset_search: [] },
  }, 'Human heart');
  assert.equal(query, 'aorta anatomy');
  assert.ok(query.split(/\\s+/).length <= 5);
});
