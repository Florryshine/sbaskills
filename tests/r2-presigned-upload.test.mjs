import test from 'node:test';
import assert from 'node:assert/strict';
import { createR2PresignedPut } from '../lib/storage/r2PresignedUpload.js';

const env = {
  R2_ACCOUNT_ID: 'account123',
  R2_ACCESS_KEY_ID: 'access123',
  R2_SECRET_ACCESS_KEY: 'secret123',
  R2_BUCKET_NAME: 'sbavideo',
  R2_PUBLIC_BASE_URL: 'https://media.example.com',
};

test('creates a signed R2 PUT URL and matching public media URL', () => {
  const result = createR2PresignedPut({
    storagePath: 'affirmations/2026-12-22/hello world.webm',
    contentType: 'video/webm',
    env,
    now: new Date('2026-12-22T12:00:00.000Z'),
  });
  assert.match(result.uploadUrl, /^https:\/\/account123\.r2\.cloudflarestorage\.com\/sbavideo\/affirmations\/2026-12-22\/hello%20world\.webm\?/);
  assert.match(result.uploadUrl, /X-Amz-Algorithm=AWS4-HMAC-SHA256/);
  assert.match(result.uploadUrl, /X-Amz-Signature=[a-f0-9]{64}/);
  assert.equal(result.publicUrl, 'https://media.example.com/affirmations/2026-12-22/hello%20world.webm');
  assert.equal(result.contentType, 'video/webm');
});

test('rejects missing R2 configuration and unsafe paths', () => {
  assert.throws(() => createR2PresignedPut({ storagePath: 'a.mp4', contentType: 'video/mp4', env: {} }), /not configured/i);
  assert.throws(() => createR2PresignedPut({ storagePath: '../private.mp4', contentType: 'video/mp4', env }), /Invalid storage path/);
});
