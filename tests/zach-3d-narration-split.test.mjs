import test from 'node:test';
import assert from 'node:assert/strict';
import { realignSceneNarrationToScript } from '../lib/zach-3d/narration-split.mjs';

const script = { narration: 'Deep in your chest, your heart never stops. It pumps blood through two loops. The right side sends blood to the lungs. The left side powers the whole body.' };
const normalize = value => String(value || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

function planWithNarrations(narrations) {
  return {
    version: 1, title: 'Heart', durationSeconds: narrations.length * 5, aspectRatio: '16:9', fps: 30,
    characters: [{ id: 'n', appearance: { gender: 'neutral', skinTone: 'medium', hair: 'short', outfit: 'shirt' }, voiceId: 'host_a' }],
    assets: [{ id: 'env', type: 'environment', asset: 'hospital' }],
    scenes: narrations.map((narration, index) => ({
      id: 's' + index, start: index * 5, end: index * 5 + 5, narration,
      characters: ['n'], environment: 'env', props: [], actions: [],
      camera: { position: [0, 1.5, 6], lookAt: [0, 1.2, 0], movement: 'static' },
      lighting: 'daylight', effects: [], captions: [], soundEffects: [], transition: 'cut',
    })),
  };
}

test('exact scene narrations are left untouched', () => {
  const plan = planWithNarrations([
    'Deep in your chest, your heart never stops.',
    'It pumps blood through two loops. The right side sends blood to the lungs.',
    'The left side powers the whole body.',
  ]);
  const result = realignSceneNarrationToScript(plan, script);
  assert.deepEqual(result.scenes.map(s => s.narration), plan.scenes.map(s => s.narration));
});

test('paraphrased scene narrations are re-segmented into exact script slices', () => {
  const plan = planWithNarrations([
    'Your heart inside the chest never stops working.',
    'There are two loops of blood flow; the right half pushes to the lungs.',
    'And the left half drives the entire body.',
  ]);
  const result = realignSceneNarrationToScript(plan, script);
  const joined = result.scenes.map(s => s.narration).join(' ');
  assert.equal(normalize(joined), normalize(script.narration));
  // each scene narration is a contiguous slice of the original punctuation
  for (const scene of result.scenes) {
    assert.ok(script.narration.includes(scene.narration), 'slice must appear verbatim: ' + scene.narration);
  }
  // scenes cover the script in order without overlap
  assert.ok(result.scenes[0].narration.startsWith('Deep in your chest'));
  assert.ok(result.scenes.at(-1).narration.includes('whole body.'));
});

test('falls back to proportional splitting when anchors fail', () => {
  const plan = planWithNarrations([
    'Completely unrelated words that match nothing at all.',
    'More unmatched text here without anchors.',
    'Nothing anchors onto the script vocabulary.',
  ]);
  const result = realignSceneNarrationToScript(plan, script);
  const joined = result.scenes.map(s => s.narration).join(' ');
  assert.equal(normalize(joined), normalize(script.narration));
});

test('keeps plan structure untouched apart from narration text', () => {
  const plan = planWithNarrations(['Paraphrased first chunk of the heart story.']);
  const result = realignSceneNarrationToScript(plan, script);
  assert.equal(result.scenes.length, 1);
  assert.equal(result.scenes[0].id, 's0');
  assert.equal(result.scenes[0].start, 0);
  assert.equal(result.title, plan.title);
});
