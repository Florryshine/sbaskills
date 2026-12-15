import { randomUUID } from 'node:crypto';
import { uploadFinalVideo } from '../lib/storage/videoStorage.js';

const required = [
  'R2_ACCOUNT_ID',
  'R2_ACCESS_KEY_ID',
  'R2_SECRET_ACCESS_KEY',
  'R2_BUCKET_NAME',
  'R2_PUBLIC_BASE_URL',
];
const missing = required.filter((key) => !String(process.env[key] || '').trim());
if (missing.length) {
  console.error('[r2-smoke] Missing required environment variables:', missing.join(', '));
  process.exit(1);
}
if (String(process.env.VIDEO_STORAGE_PROVIDER || '').toLowerCase() !== 'r2') {
  throw new Error('VIDEO_STORAGE_PROVIDER must be set to r2 for this smoke test.');
}

const body = Buffer.from(`Shiney Brain Academy R2 smoke test\nRun: ${process.env.GITHUB_RUN_ID || randomUUID()}\n`);
const storagePath = `r2-smoke-tests/${process.env.GITHUB_RUN_ID || randomUUID()}-${randomUUID()}.txt`;

const result = await uploadFinalVideo({
  storagePath,
  buffer: body,
  contentType: 'text/plain; charset=utf-8',
  env: process.env,
});

if (result.provider !== 'r2') throw new Error(`Expected r2 provider, got ${result.provider}`);
if (result.bytes !== body.length) throw new Error(`Byte count mismatch: ${result.bytes} != ${body.length}`);

console.log('[r2-smoke] SUCCESS');
console.log(`[r2-smoke] Provider: ${result.provider}`);
console.log(`[r2-smoke] Bucket: ${result.bucket}`);
console.log(`[r2-smoke] Bytes: ${result.bytes}`);
console.log(`[r2-smoke] Public URL: ${result.videoUrl}`);
