import { NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';
import { requireAdminApi } from '@/lib/require-admin-api';
import { createR2PresignedPut } from '@/lib/storage/r2PresignedUpload';

export async function POST(request) {
  const guard = await requireAdminApi();
  if (guard.response) return guard.response;
  try {
    const body = await request.json();
    const type = String(body.contentType || '');
    const size = Number(body.size || 0);
    if (!type.startsWith('video/') || !size || size > 250 * 1024 * 1024) {
      return NextResponse.json({ error: 'A video file up to 250 MB is required.' }, { status: 400 });
    }
    const ext = type.includes('mp4') ? 'mp4' : 'webm';
    const path = `affirmations/${new Date().toISOString().slice(0,10)}/${randomUUID()}.${ext}`;
    return NextResponse.json(createR2PresignedPut({ storagePath: path, contentType: type }));
  } catch (error) {
    return NextResponse.json({ error: error.message || 'Could not prepare Cloudflare upload.' }, { status: 500 });
  }
}
