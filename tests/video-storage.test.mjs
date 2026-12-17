import test from 'node:test';
import assert from 'node:assert/strict';
import { uploadFinalVideo, resolveProvider, cloudinarySignature } from '../lib/storage/videoStorage.js';

const buf = Buffer.alloc(2048, 1);
const okHead = async () => ({ ok: true, status: 200, headers: { get: () => String(buf.length) } });
const fakeSupabase = (err) => ({ storage: { from: () => ({
  upload: async () => ({ error: err ? { message: err } : null }),
  getPublicUrl: (p) => ({ data: { publicUrl: `https://sb.example/${p}` } }),
}) } });

test('default provider is R2 and refuses to write media to Supabase when R2 is not configured', async () => {
  assert.equal(resolveProvider({}), 'r2');
  await assert.rejects(uploadFinalVideo({ supabase: fakeSupabase(), storagePath: 'x/1/a.mp4', buffer: buf, env: {}, fetchImpl: okHead }), /R2 is not configured/);
});

test('failed supabase upload throws instead of returning a URL', async () => {
  await assert.rejects(uploadFinalVideo({ supabase: fakeSupabase('boom'), storagePath: 'a.mp4', buffer: buf, env: { VIDEO_STORAGE_PROVIDER: 'supabase' }, fetchImpl: okHead }), /boom/);
});

test('empty buffer and unreachable URL are rejected', async () => {
  await assert.rejects(uploadFinalVideo({ supabase: fakeSupabase(), storagePath: 'a.mp4', buffer: Buffer.alloc(0), env: {} }), /empty/);
  const head404 = async () => ({ ok: false, status: 404, headers: { get: () => null } });
  await assert.rejects(uploadFinalVideo({ supabase: fakeSupabase(), storagePath: 'a.mp4', buffer: buf, env: { VIDEO_STORAGE_PROVIDER: 'supabase' }, fetchImpl: head404 }), /not retrievable/);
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


test('R2 provider is recognized and requires complete credentials plus a public delivery base URL', async () => {
  assert.equal(resolveProvider({ VIDEO_STORAGE_PROVIDER: 'r2' }), 'r2');
  await assert.rejects(
    uploadFinalVideo({
      supabase: fakeSupabase(),
      storagePath: 'lessons/one.mp4',
      buffer: buf,
      env: { VIDEO_STORAGE_PROVIDER: 'r2' },
      fetchImpl: async () => { throw new Error('network should not be reached'); },
    }),
    /R2.*(configured|configuration|credentials)/i,
  );
});

test('R2 uploads to the bucket with SigV4 and returns the configured public URL', async () => {
  const requests = [];
  const fetchImpl = async (url, options = {}) => {
    requests.push({ url, options });
    if (options.method === 'PUT') return { ok: true, status: 200, text: async () => '' };
    return { ok: true, status: 200, headers: { get: () => String(buf.length) } };
  };
  const env = {
    VIDEO_STORAGE_PROVIDER: 'r2',
    R2_ACCOUNT_ID: 'account123',
    R2_ACCESS_KEY_ID: 'access123',
    R2_SECRET_ACCESS_KEY: 'secret123',
    R2_BUCKET_NAME: 'sbavideo',
    R2_PUBLIC_BASE_URL: 'https://media.example.com',
  };

  const result = await uploadFinalVideo({
    supabase: fakeSupabase('Supabase must not be used'),
    storagePath: 'lessons/biology/one video.mp4',
    buffer: buf,
    env,
    fetchImpl,
  });

  assert.equal(result.provider, 'r2');
  assert.equal(result.videoUrl, 'https://media.example.com/lessons/biology/one%20video.mp4');
  assert.equal(result.storagePath, 'lessons/biology/one video.mp4');
  assert.equal(requests.length, 2);
  assert.equal(requests[0].options.method, 'PUT');
  assert.match(requests[0].url, /^https:\/\/account123\.r2\.cloudflarestorage\.com\/sbavideo\//);
  assert.match(requests[0].options.headers.authorization, /^AWS4-HMAC-SHA256 Credential=access123\//);
  assert.equal(requests[0].options.headers['x-amz-content-sha256']?.length, 64);
  assert.equal(requests[1].options.method, 'HEAD');
  assert.equal(requests[1].url, result.videoUrl);
});

test('R2 upload failures never fall back to Supabase', async () => {
  let supabaseUploads = 0;
  const supabase = { storage: { from: () => ({
    upload: async () => { supabaseUploads += 1; return { error: null }; },
    getPublicUrl: () => ({ data: { publicUrl: 'https://sb.example/a.mp4' } }),
  }) } };
  const env = {
    VIDEO_STORAGE_PROVIDER: 'r2',
    R2_ACCOUNT_ID: 'account123',
    R2_ACCESS_KEY_ID: 'access123',
    R2_SECRET_ACCESS_KEY: 'secret123',
    R2_BUCKET_NAME: 'sbavideo',
    R2_PUBLIC_BASE_URL: 'https://media.example.com',
  };
  await assert.rejects(
    uploadFinalVideo({
      supabase,
      storagePath: 'a.mp4',
      buffer: buf,
      env,
      fetchImpl: async () => ({ ok: false, status: 403, text: async () => 'AccessDenied' }),
    }),
    /R2 upload failed \(403\)/,
  );
  assert.equal(supabaseUploads, 0);
});


test('R2 stores image assets in the configured bucket and verifies their public URL', async () => {
  const requests = [];
  const env = {
    VIDEO_STORAGE_PROVIDER: 'r2',
    R2_ACCOUNT_ID: 'account123',
    R2_ACCESS_KEY_ID: 'access123',
    R2_SECRET_ACCESS_KEY: 'secret123',
    R2_BUCKET_NAME: 'sbavideo',
    R2_PUBLIC_BASE_URL: 'https://media.example.com',
  };
  const { uploadStoredAsset } = await import('../lib/storage/videoStorage.js');
  const image = Buffer.from('png-image-fixture');
  const fetchImpl = async (url, options = {}) => {
    requests.push({ url, options });
    if (options.method === 'PUT') return { ok: true, status: 200, text: async () => '' };
    return { ok: true, status: 200, headers: { get: () => String(image.length) } };
  };
  const result = await uploadStoredAsset({
    storagePath: 'images/carousel/post-1/slide-0.png',
    buffer: image,
    contentType: 'image/png',
    env,
    fetchImpl,
  });
  assert.equal(result.provider, 'r2');
  assert.equal(result.url, 'https://media.example.com/images/carousel/post-1/slide-0.png');
  assert.match(requests[0].url, /\/sbavideo\/images\/carousel\/post-1\/slide-0\.png$/);
  assert.equal(requests[0].options.method, 'PUT');
  assert.equal(requests[1].options.method, 'HEAD');
});

test('R2 image removal uses a signed DELETE against the same object path', async () => {
  const requests = [];
  const env = {
    VIDEO_STORAGE_PROVIDER: 'r2',
    R2_ACCOUNT_ID: 'account123',
    R2_ACCESS_KEY_ID: 'access123',
    R2_SECRET_ACCESS_KEY: 'secret123',
    R2_BUCKET_NAME: 'sbavideo',
    R2_PUBLIC_BASE_URL: 'https://media.example.com',
  };
  const { removeStoredAsset } = await import('../lib/storage/videoStorage.js');
  await removeStoredAsset({
    storagePath: 'images/notebook/post-2.png',
    env,
    fetchImpl: async (url, options) => { requests.push({ url, options }); return { ok: true, status: 204 }; },
  });
  assert.equal(requests[0].options.method, 'DELETE');
  assert.match(requests[0].options.headers.authorization, /^AWS4-HMAC-SHA256/);
  assert.match(requests[0].url, /\/sbavideo\/images\/notebook\/post-2\.png$/);
});
