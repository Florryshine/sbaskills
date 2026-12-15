// Shared video and media storage abstraction for SBA render workers and image APIs.
//
// Providers (VIDEO_STORAGE_PROVIDER):
//   supabase   (default) – existing lesson-videos bucket; retained for legacy deployments.
//   cloudinary           – Cloudinary video upload API.
//   r2                   – Cloudflare R2 using its S3-compatible API and AWS SigV4.
//
// R2 environment:
//   R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET_NAME
//   R2_PUBLIC_BASE_URL – public custom domain (or enabled r2.dev URL) serving this bucket.
//   R2_S3_ENDPOINT     – optional override for jurisdiction-specific S3 endpoints.
//
// R2 deliberately has no automatic Supabase fallback. A failed R2 upload must fail the
// render job rather than silently continue consuming Supabase storage.
// DB contract: callers keep writing video_url + video_storage_path exactly as before.
import { createHash, createHmac } from 'node:crypto';

const CLOUDINARY_MAX_BYTES = Number(process.env.CLOUDINARY_MAX_VIDEO_BYTES || 95 * 1024 * 1024);

export function resolveProvider(env = process.env) {
  const p = String(env.VIDEO_STORAGE_PROVIDER || 'r2').toLowerCase();
  if (!['supabase', 'cloudinary', 'r2'].includes(p)) {
    throw new Error(`Unsupported VIDEO_STORAGE_PROVIDER "${p}". Use "supabase", "cloudinary", or "r2".`);
  }
  return p;
}

function cloudinaryConfig(env = process.env) {
  const cloud = env.CLOUDINARY_CLOUD_NAME || env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME;
  const key = env.CLOUDINARY_API_KEY;
  const secret = env.CLOUDINARY_API_SECRET;
  if (!cloud || !key || !secret) return null;
  return { cloud, key, secret };
}

function r2Config(env = process.env) {
  const accountId = env.R2_ACCOUNT_ID;
  const accessKeyId = env.R2_ACCESS_KEY_ID;
  const secretAccessKey = env.R2_SECRET_ACCESS_KEY;
  const bucket = env.R2_BUCKET_NAME;
  const publicBaseUrlInput = String(env.R2_PUBLIC_BASE_URL || '').trim();
  if (!accountId || !accessKeyId || !secretAccessKey || !bucket || !publicBaseUrlInput) return null;

  let endpoint;
  let publicUrl;
  try {
    endpoint = new URL(env.R2_S3_ENDPOINT || `https://${accountId}.r2.cloudflarestorage.com`);
    publicUrl = new URL(publicBaseUrlInput);
  } catch {
    return null;
  }
  if (endpoint.protocol !== 'https:' || endpoint.search || endpoint.hash || endpoint.username || endpoint.password) {
    throw new Error('R2 S3 endpoint must be a clean HTTPS URL.');
  }
  if (publicUrl.protocol !== 'https:' || publicUrl.search || publicUrl.hash || publicUrl.username || publicUrl.password) {
    throw new Error('R2 public base URL must be a clean HTTPS URL without query strings or credentials.');
  }
  const publicBaseUrl = publicUrl.toString().replace(/\/+$/, '');
  return { accessKeyId, secretAccessKey, bucket, publicBaseUrl, endpoint };
}

export function cloudinarySignature(params, secret) {
  const toSign = Object.keys(params).sort().map((k) => `${k}=${params[k]}`).join('&');
  return createHash('sha1').update(toSign + secret).digest('hex');
}

function sha256(value) {
  return createHash('sha256').update(value).digest('hex');
}

function hmac(key, value, encoding) {
  return createHmac('sha256', key).update(value).digest(encoding);
}

function awsEncode(value) {
  return encodeURIComponent(value).replace(/[!'()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
}

function buildR2ObjectUrl(cfg, storagePath) {
  const url = new URL(cfg.endpoint.toString());
  const basePath = url.pathname.replace(/\/+$/, '');
  const objectPath = storagePath.split('/').map(awsEncode).join('/');
  url.pathname = `${basePath}/${awsEncode(cfg.bucket)}/${objectPath}`;
  url.search = '';
  url.hash = '';
  return url;
}

function signR2Request({ method, url, buffer, contentType, cfg, now = new Date() }) {
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const payloadHash = sha256(buffer);
  const headers = {
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
  };
  if (contentType) headers['content-type'] = contentType;

  // Host is signed as required by SigV4, but Node fetch supplies it from the URL.
  const canonicalHeaderValues = { host: url.host, ...headers };
  const signedHeaders = Object.keys(canonicalHeaderValues).sort().join(';');
  const canonicalHeaders = Object.keys(canonicalHeaderValues).sort()
    .map((key) => `${key}:${String(canonicalHeaderValues[key]).trim().replace(/\s+/g, ' ')}\n`).join('');
  const canonicalRequest = [
    method,
    url.pathname,
    url.searchParams.toString(),
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join('\n');
  const scope = `${dateStamp}/auto/s3/aws4_request`;
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    scope,
    sha256(canonicalRequest),
  ].join('\n');
  const dateKey = hmac(`AWS4${cfg.secretAccessKey}`, dateStamp);
  const regionKey = hmac(dateKey, 'auto');
  const serviceKey = hmac(regionKey, 's3');
  const signingKey = hmac(serviceKey, 'aws4_request');
  const signature = hmac(signingKey, stringToSign, 'hex');
  headers.authorization = `AWS4-HMAC-SHA256 Credential=${cfg.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;
  return headers;
}

async function uploadR2({ storagePath, buffer, contentType, fetchImpl, cfg }) {
  const objectUrl = buildR2ObjectUrl(cfg, storagePath);
  const headers = signR2Request({ method: 'PUT', url: objectUrl, buffer, contentType, cfg });
  const response = await fetchImpl(objectUrl.toString(), { method: 'PUT', headers, body: buffer });
  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new Error(`R2 upload failed (${response.status}): ${detail.slice(0, 500) || 'no error detail returned'}`);
  }

  const encodedPath = storagePath.split('/').map(awsEncode).join('/');
  const videoUrl = `${cfg.publicBaseUrl}/${encodedPath}`;
  return { provider: 'r2', videoUrl, storagePath, bucket: cfg.bucket };
}

async function uploadSupabase({ supabase, bucket, storagePath, buffer, contentType }) {
  const { error } = await supabase.storage.from(bucket).upload(storagePath, buffer, { contentType, upsert: true });
  if (error) throw new Error(`Video upload failed: ${error.message}`);
  const { data } = supabase.storage.from(bucket).getPublicUrl(storagePath);
  if (!data?.publicUrl) throw new Error('Could not resolve the uploaded video URL.');
  return { provider: 'supabase', videoUrl: data.publicUrl, storagePath, bucket };
}

async function uploadCloudinary({ storagePath, buffer, contentType, fetchImpl, cfg }) {
  const publicId = storagePath.replace(/\.[a-z0-9]+$/i, '');
  const timestamp = Math.floor(Date.now() / 1000);
  const signed = { overwrite: 'true', public_id: publicId, timestamp: String(timestamp) };
  const form = new FormData();
  form.append('file', new Blob([buffer], { type: contentType }), storagePath.split('/').pop());
  form.append('api_key', cfg.key);
  for (const [k, v] of Object.entries(signed)) form.append(k, v);
  form.append('signature', cloudinarySignature(signed, cfg.secret));
  const res = await fetchImpl(`https://api.cloudinary.com/v1_1/${cfg.cloud}/video/upload`, { method: 'POST', body: form });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body.secure_url) {
    throw new Error(`Cloudinary upload failed (${res.status}): ${body?.error?.message || 'no secure_url returned'}`);
  }
  return { provider: 'cloudinary', videoUrl: body.secure_url, storagePath, publicId: body.public_id };
}

// Confirms the uploaded object is actually reachable before the caller marks the job complete.
export async function verifyPlayable(url, expectedBytes, fetchImpl = fetch) {
  const res = await fetchImpl(url, { method: 'HEAD' });
  if (!res.ok) throw new Error(`Uploaded video is not retrievable (HTTP ${res.status}).`);
  const len = Number(res.headers.get('content-length') || 0);
  if (len && expectedBytes && Math.abs(len - expectedBytes) > Math.max(1024, expectedBytes * 0.02)) {
    throw new Error(`Uploaded video size mismatch (stored ${len} bytes, expected ${expectedBytes}).`);
  }
}


/** Confirms that a stored media object is publicly reachable and has the expected size. */
export async function verifyStoredAsset(url, expectedBytes, fetchImpl = fetch) {
  const res = await fetchImpl(url, { method: 'HEAD' });
  if (!res.ok) throw new Error(`Uploaded asset is not retrievable (HTTP ${res.status}).`);
  const len = Number(res.headers.get('content-length') || 0);
  if (len && expectedBytes && Math.abs(len - expectedBytes) > Math.max(1024, expectedBytes * 0.02)) {
    throw new Error(`Uploaded asset size mismatch (stored ${len} bytes, expected ${expectedBytes}).`);
  }
}

/**
 * Upload any durable media asset (image, audio, document or video) through
 * the same configured provider used by video workers. R2 stores all SBA media
 * in the configured bucket while keeping the caller's storage_path contract.
 */
export async function uploadStoredAsset({
  supabase, bucket = 'media', storagePath, buffer, contentType = 'application/octet-stream',
  env = process.env, fetchImpl = fetch, verify = true,
}) {
  if (!storagePath) throw new Error('uploadStoredAsset: storagePath is required.');
  if (!buffer || !buffer.length) throw new Error('uploadStoredAsset: refusing to upload an empty asset.');
  const provider = resolveProvider(env);
  let result;

  if (provider === 'r2') {
    const cfg = r2Config(env);
    if (!cfg) throw new Error('R2 is not configured. Set R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET_NAME, and R2_PUBLIC_BASE_URL.');
    result = await uploadR2({ storagePath, buffer, contentType, fetchImpl, cfg });
  } else if (provider === 'cloudinary') {
    const cfg = cloudinaryConfig(env);
    if (!cfg) throw new Error('Cloudinary credentials are not configured.');
    const resourceType = contentType.startsWith('image/') ? 'image' : contentType.startsWith('video/') || contentType.startsWith('audio/') ? 'video' : 'raw';
    const publicId = storagePath.replace(/\.[a-z0-9]+$/i, '');
    const timestamp = Math.floor(Date.now() / 1000);
    const signed = { overwrite: 'true', public_id: publicId, timestamp: String(timestamp) };
    const form = new FormData();
    form.append('file', new Blob([buffer], { type: contentType }), storagePath.split('/').pop());
    form.append('api_key', cfg.key);
    for (const [key, value] of Object.entries(signed)) form.append(key, value);
    form.append('signature', cloudinarySignature(signed, cfg.secret));
    const response = await fetchImpl(`https://api.cloudinary.com/v1_1/${cfg.cloud}/${resourceType}/upload`, { method: 'POST', body: form });
    const body = await response.json().catch(() => ({}));
    if (!response.ok || !body.secure_url) throw new Error(`Cloudinary ${resourceType} upload failed (${response.status}): ${body?.error?.message || 'no secure_url returned'}`);
    result = { provider: 'cloudinary', videoUrl: body.secure_url, storagePath, publicId: body.public_id, bucket: null };
  } else {
    result = await uploadSupabase({ supabase, bucket, storagePath, buffer, contentType });
  }

  if (verify) await verifyStoredAsset(result.videoUrl, buffer.length, fetchImpl);
  return { ...result, url: result.videoUrl, bytes: buffer.length, contentType };
}

/** Resolve the durable public URL for an asset stored by the selected provider. */
export function getStoredAssetUrl({ supabase, bucket = 'media', storagePath, env = process.env }) {
  if (!storagePath) throw new Error('getStoredAssetUrl: storagePath is required.');
  const provider = resolveProvider(env);
  if (provider === 'r2') {
    const cfg = r2Config(env);
    if (!cfg) throw new Error('R2 is not configured. Set R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET_NAME, and R2_PUBLIC_BASE_URL.');
    const encodedPath = storagePath.split('/').map(awsEncode).join('/');
    return `${cfg.publicBaseUrl}/${encodedPath}`;
  }
  if (provider === 'cloudinary') throw new Error('Cloudinary asset URLs must be read from the stored media record.');
  const { data } = supabase.storage.from(bucket).getPublicUrl(storagePath);
  if (!data?.publicUrl) throw new Error('Could not resolve stored asset URL.');
  return data.publicUrl;
}

/** Read an R2 asset by its stable public URL, with Supabase read fallback for legacy rows. */
export async function downloadStoredAsset({ supabase, bucket = 'media', storagePath, env = process.env, fetchImpl = fetch }) {
  if (!storagePath) throw new Error('downloadStoredAsset: storagePath is required.');
  if (resolveProvider(env) === 'r2') {
    const url = getStoredAssetUrl({ storagePath, env });
    const response = await fetchImpl(url);
    if (response.ok) return Buffer.from(await response.arrayBuffer());
    // Existing rows may still point at objects uploaded before the R2 cutover.
    if (supabase) {
      const { data, error } = await supabase.storage.from(bucket).download(storagePath);
      if (!error && data) return Buffer.from(await data.arrayBuffer());
    }
    throw new Error(`Stored R2 asset is not retrievable (HTTP ${response.status}).`);
  }
  const { data, error } = await supabase.storage.from(bucket).download(storagePath);
  if (error || !data) throw new Error(`Could not download stored asset: ${error?.message || 'asset not found'}`);
  return Buffer.from(await data.arrayBuffer());
}

/** Remove an asset using the same provider and bucket/path used to upload it. */
export async function removeStoredAsset({ supabase, bucket = 'media', storagePath, env = process.env, fetchImpl = fetch }) {
  if (!storagePath) throw new Error('removeStoredAsset: storagePath is required.');
  const provider = resolveProvider(env);
  if (provider === 'r2') {
    const cfg = r2Config(env);
    if (!cfg) throw new Error('R2 is not configured.');
    const objectUrl = buildR2ObjectUrl(cfg, storagePath);
    const headers = signR2Request({ method: 'DELETE', url: objectUrl, buffer: Buffer.alloc(0), cfg });
    const response = await fetchImpl(objectUrl.toString(), { method: 'DELETE', headers });
    if (!response.ok && response.status !== 404) throw new Error(`R2 delete failed (${response.status}).`);
    return { provider: 'r2', storagePath };
  }
  if (provider === 'supabase') {
    const { error } = await supabase.storage.from(bucket).remove([storagePath]);
    if (error) throw new Error(`Supabase asset removal failed: ${error.message}`);
    return { provider: 'supabase', storagePath };
  }
  // Cloudinary deletion requires a separate signed destroy operation. Keep the
  // object rather than risk deleting a different public ID on a failed rollback.
  return { provider: 'cloudinary', storagePath, removed: false };
}

/**
 * Upload a finished video. Returns { provider, videoUrl, storagePath, bytes }.
 * Throws (never returns a null URL) when the upload could not be completed and verified.
 */
export async function uploadFinalVideo({
  supabase, bucket = 'lesson-videos', storagePath, buffer, contentType = 'video/mp4',
  env = process.env, fetchImpl = fetch, verify = true,
}) {
  if (!storagePath) throw new Error('uploadFinalVideo: storagePath is required.');
  if (!buffer || !buffer.length) throw new Error('uploadFinalVideo: refusing to upload an empty video.');
  const provider = resolveProvider(env);
  const fallback = String(env.VIDEO_STORAGE_FALLBACK || '').toLowerCase() === 'supabase';
  let result;
  if (provider === 'r2') {
    const cfg = r2Config(env);
    if (!cfg) {
      throw new Error('R2 is not configured. Set R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET_NAME, and R2_PUBLIC_BASE_URL.');
    }
    result = await uploadR2({ storagePath, buffer, contentType, fetchImpl, cfg });
  } else if (provider === 'cloudinary') {
    const cfg = cloudinaryConfig(env);
    try {
      if (!cfg) throw new Error('Cloudinary credentials are not configured.');
      if (buffer.length > CLOUDINARY_MAX_BYTES) throw new Error(`Video is ${buffer.length} bytes, above the Cloudinary limit of ${CLOUDINARY_MAX_BYTES}.`);
      result = await uploadCloudinary({ storagePath, buffer, contentType, fetchImpl, cfg });
    } catch (err) {
      if (!fallback) throw err;
      console.warn(`[video-storage] Cloudinary failed (${err.message}); falling back to Supabase.`);
      result = await uploadSupabase({ supabase, bucket, storagePath, buffer, contentType });
    }
  } else {
    result = await uploadSupabase({ supabase, bucket, storagePath, buffer, contentType });
  }
  if (verify) await verifyPlayable(result.videoUrl, buffer.length, fetchImpl);
  return { ...result, bytes: buffer.length };
}
