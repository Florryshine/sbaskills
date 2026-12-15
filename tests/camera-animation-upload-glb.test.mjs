import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { uploadGlbWithTus } = require('../lib/camera-animation/upload-glb.js');

test('uploads a GLB in resumable chunks using the signed token', async () => {
  const bytes = new Blob([Buffer.alloc(13, 7)]);
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push({ url, options });
    if (options.method === 'POST') {
      return new Response(null, { status: 201, headers: { Location: '/storage/v1/upload/resumable/upload-1', 'Upload-Offset': '0' } });
    }
    if (options.method === 'PATCH') {
      const next = Number(options.headers['Upload-Offset']) + options.body.size;
      return new Response(null, { status: 204, headers: { 'Upload-Offset': String(next) } });
    }
    throw new Error('Unexpected request ' + options.method);
  };
  const result = await uploadGlbWithTus({
    file: bytes,
    assetPath: 'character-animation-assets/test/character.glb',
    assetBucket: 'character-animation-assets',
    uploadToken: 'signed-token',
    supabaseUrl: 'https://example.supabase.co',
    anonKey: 'sb_publishable_test',
    chunkSize: 5,
    fetchImpl,
  });
  assert.equal(result.size, 13);
  assert.equal(calls[0].url, 'https://example.storage.supabase.co/storage/v1/upload/resumable');
  assert.equal(calls[0].options.headers['x-signature'], 'signed-token');
  assert.equal(calls.filter((call) => call.options.method === 'PATCH').length, 3);
  assert.equal(calls.at(-1).options.headers['Upload-Offset'], '10');
});

test('rejects a missing upload location', async () => {
  await assert.rejects(uploadGlbWithTus({
    file: new Blob([Buffer.alloc(4)]),
    assetPath: 'character-animation-assets/test/a.glb',
    assetBucket: 'character-animation-assets',
    uploadToken: 'token',
    supabaseUrl: 'https://example.supabase.co',
    fetchImpl: async () => new Response(null, { status: 201 }),
  }), /upload location/);
});
