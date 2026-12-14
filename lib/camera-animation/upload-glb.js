// Resumable direct-to-Storage GLB upload using Supabase's TUS endpoint.
// Signed upload tokens are created by the admin API; the browser never receives a service key.
function encodeMetadata(value) {
  return btoa(String(value));
}

function resumableEndpoint(supabaseUrl) {
  const base = new URL(supabaseUrl);
  if (base.hostname.endsWith('.supabase.co')) {
    base.hostname = base.hostname.replace(/\.supabase\.co$/, '.storage.supabase.co');
  }
  base.pathname = '/storage/v1/upload/resumable';
  base.search = '';
  base.hash = '';
  return base.toString();
}

async function getOffset(location, fetchImpl) {
  const response = await fetchImpl(location, {
    method: 'HEAD',
    headers: { 'Tus-Resumable': '1.0.0' },
  });
  if (!response.ok) throw new Error('Could not resume the GLB upload after a network interruption.');
  return Number(response.headers.get('Upload-Offset') || 0);
}

async function uploadGlbWithTus({
  file,
  assetPath,
  assetBucket,
  uploadToken,
  supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL,
  anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  fetchImpl = fetch,
  chunkSize = 6 * 1024 * 1024,
}) {
  if (!file || !file.size) throw new Error('The GLB file is empty.');
  if (!assetPath || !assetBucket || !uploadToken) throw new Error('The signed GLB upload details are incomplete.');
  if (!supabaseUrl) throw new Error('Supabase Storage URL is not configured.');

  const endpoint = resumableEndpoint(supabaseUrl);
  const metadata = [
    ['bucketName', assetBucket],
    ['objectName', assetPath],
    ['contentType', 'model/gltf-binary'],
    ['cacheControl', '31536000'],
  ].map(([key, value]) => key + ' ' + encodeMetadata(value)).join(',');
  const created = await fetchImpl(endpoint, {
    method: 'POST',
    headers: {
      'Tus-Resumable': '1.0.0',
      'Upload-Length': String(file.size),
      'Upload-Metadata': metadata,
      'x-signature': uploadToken,
      ...(anonKey ? { apikey: anonKey } : {}),
    },
  });
  if (!created.ok) throw new Error('Could not start resumable GLB upload (' + created.status + ').');
  const location = created.headers.get('Location');
  if (!location) throw new Error('Storage did not return a resumable upload location.');
  const uploadUrl = new URL(location, endpoint).toString();

  let offset = Number(created.headers.get('Upload-Offset') || 0);
  let failures = 0;
  while (offset < file.size) {
    const chunk = file.slice(offset, Math.min(offset + chunkSize, file.size));
    try {
      const response = await fetchImpl(uploadUrl, {
        method: 'PATCH',
        headers: {
          'Tus-Resumable': '1.0.0',
          'Upload-Offset': String(offset),
          'Content-Type': 'application/offset+octet-stream',
        },
        body: chunk,
      });
      if (response.status === 409) {
        offset = await getOffset(uploadUrl, fetchImpl);
        continue;
      }
      if (!response.ok) throw new Error('Storage rejected a GLB upload chunk (' + response.status + ').');
      const nextOffset = Number(response.headers.get('Upload-Offset'));
      offset = Number.isFinite(nextOffset) && nextOffset > offset ? nextOffset : offset + chunk.size;
      failures = 0;
    } catch (error) {
      failures += 1;
      if (failures > 4) throw error;
      await new Promise((resolve) => setTimeout(resolve, Math.min(4000, 500 * (2 ** (failures - 1)))));
      offset = await getOffset(uploadUrl, fetchImpl);
    }
  }
  return { assetPath, assetBucket, size: file.size };
}

module.exports = { uploadGlbWithTus };
