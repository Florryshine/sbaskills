import { createHash, createHmac } from 'node:crypto';

const hash = (value) => createHash('sha256').update(value).digest('hex');
const hmac = (key, value, encoding) => createHmac('sha256', key).update(value).digest(encoding);
const enc = (value) => encodeURIComponent(value).replace(/[!'()*]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase());
const canonicalQuery = (params) => [...params.entries()]
  .sort(([a, av], [b, bv]) => a.localeCompare(b) || av.localeCompare(bv))
  .map(([k, v]) => enc(k) + '=' + enc(v)).join('&');

export function createR2PresignedPut({ storagePath, contentType, env = process.env, now = new Date(), expiresSeconds = 900 }) {
  const { R2_ACCOUNT_ID: account, R2_ACCESS_KEY_ID: access, R2_SECRET_ACCESS_KEY: secret, R2_BUCKET_NAME: bucket, R2_PUBLIC_BASE_URL: publicBase } = env;
  if (!account || !access || !secret || !bucket || !publicBase) throw new Error('Cloudflare R2 is not configured.');
  if (!storagePath || storagePath.startsWith('/') || storagePath.split('/').includes('..')) throw new Error('Invalid storage path.');
  const endpoint = new URL(env.R2_S3_ENDPOINT || 'https://' + account + '.r2.cloudflarestorage.com');
  if (endpoint.protocol !== 'https:') throw new Error('R2 endpoint must use HTTPS.');
  const objectPath = '/' + enc(bucket) + '/' + storagePath.split('/').map(enc).join('/');
  const url = new URL(endpoint.origin + objectPath);
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const date = amzDate.slice(0, 8);
  const scope = date + '/auto/s3/aws4_request';
  const params = new URLSearchParams({
    'X-Amz-Algorithm': 'AWS4-HMAC-SHA256',
    'X-Amz-Credential': access + '/' + scope,
    'X-Amz-Date': amzDate,
    'X-Amz-Expires': String(expiresSeconds),
    'X-Amz-SignedHeaders': 'host',
  });
  const query = canonicalQuery(params);
  const canonicalRequest = ['PUT', url.pathname, query, 'host:' + url.host + '\n', 'host', 'UNSIGNED-PAYLOAD'].join('\n');
  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, scope, hash(canonicalRequest)].join('\n');
  const kDate = hmac('AWS4' + secret, date);
  const kRegion = hmac(kDate, 'auto');
  const kService = hmac(kRegion, 's3');
  const kSigning = hmac(kService, 'aws4_request');
  const signature = hmac(kSigning, stringToSign, 'hex');
  const uploadUrl = url.origin + url.pathname + '?' + query + '&X-Amz-Signature=' + signature;
  const publicUrl = String(publicBase).replace(/\/+$/, '') + '/' + storagePath.split('/').map(enc).join('/');
  return { uploadUrl, publicUrl, storagePath, contentType, expiresIn: expiresSeconds };
}
