// Attachment storage on Cloudflare R2 for the community feature.
// Reuses the project's SigV4 presigned-PUT helper and adds a DELETE signer so
// moderators can remove illegal files. Files land under
// `community/<communityId>/<yyyy>/<mm>/<uuid>.<ext>` and are referenced by
// their public base URL (R2_PUBLIC_BASE_URL), which is also the allow-list the
// message API checks attachments against.
import { createHash, createHmac } from 'node:crypto';
import { randomUUID } from 'node:crypto';
import { createR2PresignedPut } from '../storage/r2PresignedUpload.js';
import { ATTACHMENT_POLICY, CommunityError, extensionForMime, kindForMime, normalizeAttachmentMime } from './shared.js';

const UPLOAD_TTL_SECONDS = 900;

export function r2Config(env = process.env) {
  return {
    accountId: env.R2_ACCOUNT_ID,
    accessKeyId: env.R2_ACCESS_KEY_ID,
    secretAccessKey: env.R2_SECRET_ACCESS_KEY,
    bucket: env.R2_BUCKET_NAME,
    publicBaseUrl: env.R2_PUBLIC_BASE_URL,
    endpoint: env.R2_S3_ENDPOINT,
  };
}

export function isR2Configured(env = process.env) {
  const c = r2Config(env);
  return Boolean(c.accountId && c.accessKeyId && c.secretAccessKey && c.bucket && c.publicBaseUrl);
}

/** URL prefix that attachments of a community must start with. */
export function communityUrlPrefix(communityId, env = process.env) {
  const base = String(env.R2_PUBLIC_BASE_URL || '').replace(/\/+$/, '');
  return `${base}/community/${communityId}/`;
}

/** Validate an upload request and return a presigned PUT for the browser. */
export function createCommunityUpload({ communityId, contentType, size, env = process.env }) {
  if (!/^[0-9a-f-]{36}$/i.test(communityId || '')) throw new CommunityError(400, 'invalid_id', 'Community is not valid.');
  const mime = normalizeAttachmentMime(contentType);
  const kind = kindForMime(mime);
  if (!kind) throw new CommunityError(400, 'unsupported_type', 'That file type is not supported.');
  const bytes = Number(size);
  if (!Number.isFinite(bytes) || bytes <= 0) throw new CommunityError(400, 'invalid_size', 'File size is required.');
  if (bytes > ATTACHMENT_POLICY[kind].maxBytes) {
    throw new CommunityError(400, 'file_too_large', `${ATTACHMENT_POLICY[kind].label} must be at most ${Math.round(ATTACHMENT_POLICY[kind].maxBytes / 1024 / 1024)} MB.`);
  }
  const ext = extensionForMime(mime);
  const now = new Date();
  const yyyy = now.getUTCFullYear();
  const mm = String(now.getUTCMonth() + 1).padStart(2, '0');
  const storagePath = `community/${communityId}/${yyyy}/${mm}/${randomUUID()}.${ext}`;
  try {
    const signed = createR2PresignedPut({ storagePath, contentType: mime, env, expiresSeconds: UPLOAD_TTL_SECONDS });
    return { ...signed, kind, maxBytes: ATTACHMENT_POLICY[kind].maxBytes };
  } catch (error) {
    throw new CommunityError(503, 'storage_unavailable', 'File storage is not configured yet.');
  }
}

// --- Minimal SigV4 signer for deleting objects ---------------------------------

const sha256 = (value) => createHash('sha256').update(value).digest('hex');
const hmac = (key, value) => createHmac('sha256', key).update(value).digest();
const encode = (value) => encodeURIComponent(value).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());

/** Build the Authorization header for an S3-compatible DELETE of one object. */
export function signR2Delete({ storagePath, env = process.env, now = new Date() }) {
  const c = r2Config(env);
  if (!c.accountId || !c.accessKeyId || !c.secretAccessKey || !c.bucket) {
    throw new CommunityError(503, 'storage_unavailable', 'File storage is not configured yet.');
  }
  if (!storagePath || storagePath.startsWith('/') || storagePath.split('/').includes('..')) {
    throw new CommunityError(400, 'invalid_path', 'Invalid storage path.');
  }
  const endpoint = new URL(c.endpoint || `https://${c.accountId}.r2.cloudflarestorage.com`);
  const path = '/' + [c.bucket, ...storagePath.split('/')].map(encode).join('/');
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const date = amzDate.slice(0, 8);
  const scope = `${date}/auto/s3/aws4_request`;
  const canonicalHeaders = `host:${endpoint.host}\n`;
  const canonicalRequest = ['DELETE', path, '', canonicalHeaders, 'host', 'UNSIGNED-PAYLOAD'].join('\n');
  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, scope, sha256(canonicalRequest)].join('\n');
  const signingKey = hmac(hmac(hmac(hmac('AWS4' + c.secretAccessKey, date), 'auto'), 's3'), 'aws4_request');
  const signature = createHmac('sha256', signingKey).update(stringToSign).digest('hex');
  const authorization = `AWS4-HMAC-SHA256 Credential=${c.accessKeyId}/${scope}, SignedHeaders=host, Signature=${signature}`;
  return { url: endpoint.origin + path, headers: { Authorization: authorization, 'x-amz-date': amzDate, 'x-amz-content-sha256': 'UNSIGNED-PAYLOAD' } };
}

/** Extract the R2 object key from a public attachment URL (same bucket only). */
export function storagePathFromUrl(url, env = process.env) {
  const base = String(env.R2_PUBLIC_BASE_URL || '').replace(/\/+$/, '');
  if (!base || typeof url !== 'string' || !url.startsWith(base + '/')) return null;
  return decodeURIComponent(url.slice(base.length + 1));
}

export async function deleteCommunityFile(url, { env = process.env, fetchImpl = fetch } = {}) {
  const storagePath = storagePathFromUrl(url, env);
  if (!storagePath || !storagePath.startsWith('community/')) return false;
  const signed = signR2Delete({ storagePath, env });
  const response = await fetchImpl(signed.url, { method: 'DELETE', headers: signed.headers });
  if (!response.ok && response.status !== 404) throw new CommunityError(502, 'storage_delete_failed', 'Could not remove the file from storage.');
  return true;
}
