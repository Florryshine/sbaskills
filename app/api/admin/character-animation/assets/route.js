import { NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';
import { requireAdminApi } from '@/lib/require-admin-api';
import { createAdminClient } from '@/lib/supabase-admin';

export const runtime = 'nodejs';
export const maxDuration = 60;

const BUCKET = 'lesson-videos';
const MAX_BYTES = 100 * 1024 * 1024;

export async function POST(req) {
  const { user, response } = await requireAdminApi();
  if (response) return response;
  const form = await req.formData();
  const file = form.get('file');
  const kind = String(form.get('kind') || '');
  if (!file || typeof file.arrayBuffer !== 'function') return NextResponse.json({ error: 'A GLB file is required.' }, { status: 400 });
  if (!['character', 'environment', 'prop'].includes(kind)) return NextResponse.json({ error: 'Unsupported 3D asset type.' }, { status: 400 });
  if (!String(file.name || '').toLowerCase().endsWith('.glb')) return NextResponse.json({ error: 'Upload a self-contained .glb file.' }, { status: 400 });
  if (!file.size || file.size > MAX_BYTES) return NextResponse.json({ error: 'GLB files must be smaller than 100 MB.' }, { status: 413 });

  const buffer = Buffer.from(await file.arrayBuffer());
  if (buffer.subarray(0, 4).toString() !== 'glTF') return NextResponse.json({ error: 'The uploaded file is not a valid binary GLB.' }, { status: 400 });
  const owner = String(user?.id || 'admin').replace(/[^a-zA-Z0-9_-]/g, '');
  const storagePath = `character-animation-assets/${owner}/${kind}-${randomUUID()}.glb`;
  const supabase = createAdminClient();
  const { error } = await supabase.storage.from(BUCKET).upload(storagePath, buffer, {
    contentType: 'model/gltf-binary',
    upsert: false,
    cacheControl: '31536000',
  });
  if (error) return NextResponse.json({ error: `Could not store 3D asset: ${error.message}` }, { status: 500 });
  return NextResponse.json({ assetPath: storagePath, assetBucket: BUCKET, size: buffer.length, kind });
}
