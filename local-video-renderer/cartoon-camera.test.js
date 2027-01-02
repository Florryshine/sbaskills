import test from 'node:test';
import assert from 'node:assert/strict';
import { cameraTransform } from '../cartoon/engine/fx/camera-motion.js';

test('default camera uses subtle cinematic motion instead of remaining locked off', () => {
  const start = cameraTransform('none', 0, 10);
  const middle = cameraTransform('none', 5, 10);
  const end = cameraTransform('none', 10, 10);
  assert.ok(start.scale > 1);
  assert.ok(end.scale > start.scale);
  assert.notEqual(start.tx, end.tx);
});

test('zoom and pan presets create visible but bounded camera moves', () => {
  const zoom = cameraTransform('zoom-in', 10, 10);
  const pan = cameraTransform('pan-left', 10, 10);
  assert.ok(zoom.scale >= 1.12);
  const panStart = cameraTransform('pan-left', 0, 10);
  assert.ok(Math.abs(pan.tx - panStart.tx) >= 120);
  assert.ok(Math.abs(pan.tx) <= 180);
});

test('camera movement remains smooth and bounded at scene boundaries', () => {
  for (const move of ['none', 'zoom-in', 'zoom-out', 'pan-left', 'pan-right']) {
    const before = cameraTransform(move, -1, 10);
    const after = cameraTransform(move, 11, 10);
    assert.ok(Number.isFinite(before.scale) && Number.isFinite(before.tx));
    assert.ok(Number.isFinite(after.scale) && Number.isFinite(after.tx));
    assert.ok(after.scale >= 1 && after.scale <= 1.2);
  }
});
