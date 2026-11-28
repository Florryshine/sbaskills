import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateStorageEncoding, MAX_STORAGE_VIDEO_BYTES } from './visual-learning-encoding.mjs';

test('five-minute 1080p episode receives a usable bitrate and stays under the storage budget', () => {
  const result = calculateStorageEncoding({ durationSeconds: 300, width: 1920, height: 1080 });
  assert.ok(result.videoBitrate > 900_000);
  assert.equal(result.width, 1920);
  assert.equal(result.height, 1080);
  assert.ok(result.estimatedBytes <= MAX_STORAGE_VIDEO_BYTES);
});

test('long portrait episodes preserve aspect ratio while reducing resolution and bitrate', () => {
  const result = calculateStorageEncoding({ durationSeconds: 900, width: 1080, height: 1920 });
  assert.ok(result.videoBitrate >= 100_000);
  assert.ok(result.width <= 640);
  assert.ok(result.height <= 1140);
  assert.ok(result.height > result.width);
  assert.ok(result.estimatedBytes <= MAX_STORAGE_VIDEO_BYTES);
});

test('rejects invalid duration and unsupported storage budgets', () => {
  assert.throws(() => calculateStorageEncoding({ durationSeconds: 0, width: 1920, height: 1080 }), /duration/i);
  assert.throws(() => calculateStorageEncoding({ durationSeconds: 9000, width: 1920, height: 1080 }), /too long/i);
});
