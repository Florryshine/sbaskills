import { NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';
import { requireAdminApi } from '@/lib/require-admin-api';
import { createAdminClient } from '@/lib/supabase-admin';

export const runtime = 'nodejs';

const BUCKET = 'character-animation-assets';
const MAX_BYTES = 50 * 1024 * 1024;

export async function POST(req) {
  const { user, response } = await requireAdminApi();
  if (response) return response;
  let body;
  try { body = await req.json(); } catch { return NextResponse.json({ error: 'Invalid upload request.' }, { status: 400 }); }
  const kind = String(body?.kind || '');
  const fileName = String(body?.fileName || '');
  const size = Number(body?.size) || 0;
  if (!['character', 'environment', 'prop'].includes(kind)) return NextResponse.json({ error: 'Unsupported 3D asset type.' }, { status: 400 });
  if (!fileName.toLowerCase().endsWith('.glb')) return NextResponse.json({ error: 'Upload a self-contained .glb file.' }, { status: 400 });
  if (!size || size > MAX_BYTES) return NextResponse.json({ error: 'GLB files must be smaller than 100 MB.' }, { status: 413 });

  const owner = String(user?.id || 'admin').replace(/[^a-zA-Z0-9_-]/g, '');
  const assetPath = `character-animation-assets/${owner}/${kind}-${randomUUID()}.glb`;
  const supabase = createAdminClient();
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUploadUrl(assetPath, { upsert: false });
  if (error || !data?.token) return NextResponse.json({ error: `Could not prepare shared asset upload: ${error?.message || 'missing upload token'}` }, { status: 500 });
  return NextResponse.json({ assetPath, assetBucket: BUCKET, uploadToken: data.token, size, kind });
}
