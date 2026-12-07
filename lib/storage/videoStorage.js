// Shared final-video storage abstraction for every SBA render worker.
//
// Providers (VIDEO_STORAGE_PROVIDER):
//   supabase   (default) – the existing `lesson-videos` bucket. Behaviour is identical to the
//                          per-worker code this replaces.
//   cloudinary           – unsigned-secret REST upload (no SDK needed in workers). Requires
//                          CLOUDINARY_CLOUD_NAME (or NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME),
//                          CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET.
//
// VIDEO_STORAGE_FALLBACK=supabase lets a Cloudinary failure (or an oversize file) fall back to
// Supabase instead of failing the job. Without it a failed upload throws, so a job is never
// marked successful without a playable URL.
//
// Idempotency: the logical `storagePath` is stable per job. Supabase uses upsert; Cloudinary uses
// public_id = storagePath (sans extension) with overwrite=true, so retries never duplicate.
// DB contract: callers keep writing `video_url` + `video_storage_path` exactly as before; the
// returned `provider` can be stored in metadata so future cleanup knows where a file lives.
import { createHash } from 'node:crypto';

const CLOUDINARY_MAX_BYTES = Number(process.env.CLOUDINARY_MAX_VIDEO_BYTES || 95 * 1024 * 1024);

export function resolveProvider(env = process.env) {
  const p = String(env.VIDEO_STORAGE_PROVIDER || 'supabase').toLowerCase();
  if (!['supabase', 'cloudinary'].includes(p)) {
    throw new Error(`Unsupported VIDEO_STORAGE_PROVIDER "${p}". Use "supabase" or "cloudinary".`);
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

export function cloudinarySignature(params, secret) {
  const toSign = Object.keys(params).sort().map((k) => `${k}=${params[k]}`).join('&');
  return createHash('sha1').update(toSign + secret).digest('hex');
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
  if (provider === 'cloudinary') {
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
