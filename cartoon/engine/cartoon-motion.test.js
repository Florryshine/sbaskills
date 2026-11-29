import test from 'node:test';
import assert from 'node:assert/strict';
import { characterX } from './cartoon-motion.js';

test('walk and run move characters in their facing direction', () => {
  assert.ok(characterX({ x: 300, action: 'walk', time: 5, duration: 10, width: 1080, height: 1920 }) > 300);
  assert.ok(characterX({ x: 700, action: 'run', time: 5, duration: 10, width: 1080, height: 1920 }) < 700);
});

test('idle and unsupported actions do not drift', () => {
  assert.equal(characterX({ x: 420, action: 'idle', time: 9, duration: 10, width: 1080, height: 1920 }), 420);
});

test('keeps the full character inside portrait, landscape and square stages', () => {
  for (const [width, height] of [[1080, 1920], [1920, 1080], [1080, 1080]]) {
    const x = characterX({ x: 850, action: 'run', time: 10, duration: 10, width, height, scale: 1.5 });
    const halfWidth = (200 * 1.5 * (height / 1500) / width) * 1000;
    assert.ok(x - halfWidth >= -1e-9);
    assert.ok(x + halfWidth <= 1000 + 1e-9);
  }
});

test('clamps an initially off-stage character before movement', () => {
  const x = characterX({ x: 999, action: 'idle', time: 0, duration: 5, width: 1080, height: 1920 });
  const halfWidth = (200 * (1920 / 1500) / 1080) * 1000;
  assert.ok(x + halfWidth <= 1000 + 1e-9);
});
