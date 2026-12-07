import test from 'node:test';
import assert from 'node:assert/strict';
import { uploadFinalVideo, resolveProvider, cloudinarySignature } from '../lib/storage/videoStorage.js';

const buf = Buffer.alloc(2048, 1);
const okHead = async () => ({ ok: true, status: 200, headers: { get: () => String(buf.length) } });
const fakeSupabase = (err) => ({ storage: { from: () => ({
  upload: async () => ({ error: err ? { message: err } : null }),
  getPublicUrl: (p) => ({ data: { publicUrl: `https://sb.example/${p}` } }),
}) } });

test('default provider is supabase and result keeps the same URL shape', async () => {
  assert.equal(resolveProvider({}), 'supabase');
  const r = await uploadFinalVideo({ supabase: fakeSupabase(), storagePath: 'x/1/a.mp4', buffer: buf, env: {}, fetchImpl: okHead });
  assert.equal(r.videoUrl, 'https://sb.example/x/1/a.mp4');
  assert.equal(r.provider, 'supabase');
});

test('failed supabase upload throws instead of returning a URL', async () => {
  await assert.rejects(uploadFinalVideo({ supabase: fakeSupabase('boom'), storagePath: 'a.mp4', buffer: buf, env: {}, fetchImpl: okHead }), /boom/);
});

test('empty buffer and unreachable URL are rejected', async () => {
  await assert.rejects(uploadFinalVideo({ supabase: fakeSupabase(), storagePath: 'a.mp4', buffer: Buffer.alloc(0), env: {} }), /empty/);
  const head404 = async () => ({ ok: false, status: 404, headers: { get: () => null } });
  await assert.rejects(uploadFinalVideo({ supabase: fakeSupabase(), storagePath: 'a.mp4', buffer: buf, env: {}, fetchImpl: head404 }), /not retrievable/);
});

test('cloudinary upload uses a stable public_id with overwrite and signs the request', async () => {
  let sent;
  const fetchImpl = async (url, opts) => {
    if (opts?.method === 'POST') { sent = { url, form: opts.body }; return { ok: true, status: 200, json: async () => ({ secure_url: 'https://res.cloudinary.com/c/video/upload/x/1/a.mp4', public_id: 'x/1/a' }) }; }
    return okHead();
  };
  const env = { VIDEO_STORAGE_PROVIDER: 'cloudinary', CLOUDINARY_CLOUD_NAME: 'c', CLOUDINARY_API_KEY: 'k', CLOUDINARY_API_SECRET: 's' };
  const r = await uploadFinalVideo({ supabase: fakeSupabase(), storagePath: 'x/1/a.mp4', buffer: buf, env, fetchImpl });
  assert.equal(r.provider, 'cloudinary');
  assert.equal(sent.form.get('public_id'), 'x/1/a');
  assert.equal(sent.form.get('overwrite'), 'true');
  assert.equal(sent.form.get('signature'), cloudinarySignature({ overwrite: 'true', public_id: 'x/1/a', timestamp: sent.form.get('timestamp') }, 's'));
});

test('cloudinary failure throws unless VIDEO_STORAGE_FALLBACK=supabase', async () => {
  const fetchImpl = async (u, o) => o?.method === 'POST' ? { ok: false, status: 401, json: async () => ({ error: { message: 'bad key' } }) } : okHead();
  const env = { VIDEO_STORAGE_PROVIDER: 'cloudinary', CLOUDINARY_CLOUD_NAME: 'c', CLOUDINARY_API_KEY: 'k', CLOUDINARY_API_SECRET: 's' };
  await assert.rejects(uploadFinalVideo({ supabase: fakeSupabase(), storagePath: 'a.mp4', buffer: buf, env, fetchImpl }), /bad key/);
  const r = await uploadFinalVideo({ supabase: fakeSupabase(), storagePath: 'a.mp4', buffer: buf, env: { ...env, VIDEO_STORAGE_FALLBACK: 'supabase' }, fetchImpl });
  assert.equal(r.provider, 'supabase');
});

test('unknown provider is rejected', () => assert.throws(() => resolveProvider({ VIDEO_STORAGE_PROVIDER: 'ftp' }), /Unsupported/));
