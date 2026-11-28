import { NextRequest, NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';
import { requireAdminApi } from '@/lib/require-admin-api';
import { createAdminClient } from '@/lib/supabase-admin';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const BUCKET = 'music-studio-beats';
const MAX_BYTES = 50 * 1024 * 1024;
const ALLOWED_TYPES = new Set(['audio/mpeg', 'audio/mp3', 'audio/wav', 'audio/x-wav', 'audio/ogg', 'audio/flac', 'audio/mp4', 'audio/aac']);
const LICENSES = new Set(['original', 'cc0', 'cc_by', 'licensed', 'public_domain']);

function isObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function safeName(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(-90) || 'beat-audio';
}

export async function GET() {
  const auth = await requireAdminApi();
  if (auth.response) return auth.response;
  const supabase = createAdminClient();
  const { data, error } = await supabase.from('music_beats')
    .select('id,title,genre,bpm,musical_key,duration_seconds,license_type,attribution,source_url,storage_path,mime_type,file_size_bytes,status,created_at')
    .neq('status', 'archived')
    .order('created_at', { ascending: false })
    .limit(100);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const beats = await Promise.all((data ?? []).map(async (beat) => {
    if (beat.status !== 'ready') return { ...beat, previewUrl: null };
    const { data: signed, error: signError } = await supabase.storage.from(BUCKET).createSignedUrl(beat.storage_path, 15 * 60);
    return { ...beat, previewUrl: signError ? null : signed?.signedUrl ?? null };
  }));
  return NextResponse.json({ beats });
}

export async function POST(req: NextRequest) {
  const auth = await requireAdminApi();
  if (auth.response) return auth.response;
  let body: Record<string, unknown>;
  try {
    const parsed = await req.json();
    if (!isObject(parsed)) throw new Error('Expected an object');
    body = parsed;
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const title = typeof body.title === 'string' ? body.title.trim().slice(0, 160) : '';
  const genre = typeof body.genre === 'string' ? body.genre.trim().slice(0, 60) : 'other';
  const licenseType = typeof body.licenseType === 'string' ? body.licenseType : '';
  const attribution = typeof body.attribution === 'string' ? body.attribution.trim().slice(0, 1000) : '';
  const sourceUrl = typeof body.sourceUrl === 'string' ? body.sourceUrl.trim().slice(0, 1000) : '';
  const fileName = typeof body.fileName === 'string' ? body.fileName : '';
  const mimeType = typeof body.mimeType === 'string' ? body.mimeType.toLowerCase() : '';
  const size = Number(body.fileSizeBytes);
  const bpm = body.bpm === '' || body.bpm == null ? null : Number(body.bpm);
  const musicalKey = typeof body.musicalKey === 'string' ? body.musicalKey.trim().slice(0, 12) : null;
  const duration = body.durationSeconds == null || body.durationSeconds === '' ? null : Number(body.durationSeconds);

  if (!title || !fileName || !ALLOWED_TYPES.has(mimeType) || !Number.isInteger(size) || size <= 0 || size > MAX_BYTES) {
    return NextResponse.json({ error: 'Provide a title and an audio file no larger than 50 MB in MP3, WAV, OGG, FLAC, M4A or AAC format.' }, { status: 400 });
  }
  if (!LICENSES.has(licenseType)) return NextResponse.json({ error: 'Select a valid rights/licence category.' }, { status: 400 });
  if (licenseType !== 'original' && !attribution) return NextResponse.json({ error: 'Attribution/source details are required for non-original audio.' }, { status: 400 });
  if (bpm !== null && (!Number.isInteger(bpm) || bpm < 40 || bpm > 240)) return NextResponse.json({ error: 'BPM must be between 40 and 240.' }, { status: 400 });
  if (duration !== null && (!Number.isFinite(duration) || duration <= 0)) return NextResponse.json({ error: 'Duration must be positive.' }, { status: 400 });

  const storagePath = `${auth.user.id}/${randomUUID()}-${safeName(fileName)}`;
  const supabase = createAdminClient();
  const { data: upload, error: uploadError } = await supabase.storage.from(BUCKET).createSignedUploadUrl(storagePath);
  if (uploadError || !upload) return NextResponse.json({ error: uploadError?.message || 'Could not prepare the private upload.' }, { status: 500 });

  const { data: beat, error } = await supabase.from('music_beats').insert({
    title, genre, bpm, musical_key: musicalKey, duration_seconds: duration,
    license_type: licenseType, attribution: attribution || null, source_url: sourceUrl || null,
    storage_path: storagePath, mime_type: mimeType, file_size_bytes: size,
    status: 'uploading', uploaded_by: auth.user.id,
  }).select('id,title,storage_path').single();
  if (error) {
    await supabase.storage.from(BUCKET).remove([storagePath]);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ beat, bucket: BUCKET, path: storagePath, token: upload.token });
}

export async function PATCH(req: NextRequest) {
  const auth = await requireAdminApi();
  if (auth.response) return auth.response;
  let body: Record<string, unknown>;
  try {
    const parsed = await req.json();
    if (!isObject(parsed)) throw new Error('Expected an object');
    body = parsed;
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }
  const id = typeof body.id === 'string' ? body.id : '';
  if (!id) return NextResponse.json({ error: 'Beat id is required.' }, { status: 400 });

  const supabase = createAdminClient();
  const { data: beat, error: fetchError } = await supabase.from('music_beats')
    .select('id,storage_path,status,uploaded_by,file_size_bytes,mime_type').eq('id', id).maybeSingle();
  if (fetchError) return NextResponse.json({ error: fetchError.message }, { status: 500 });
  if (!beat) return NextResponse.json({ error: 'Beat not found.' }, { status: 404 });
  if (beat.status !== 'uploading') return NextResponse.json({ error: 'This beat is not awaiting upload completion.' }, { status: 409 });

  const slash = beat.storage_path.lastIndexOf('/');
  const folder = slash >= 0 ? beat.storage_path.slice(0, slash) : '';
  const file = slash >= 0 ? beat.storage_path.slice(slash + 1) : beat.storage_path;
  const { data: objects, error: listError } = await supabase.storage.from(BUCKET).list(folder, { search: file, limit: 10 });
  if (listError) return NextResponse.json({ error: listError.message }, { status: 500 });
  const stored = (objects ?? []).find((item) => item.name === file);
  if (!stored) return NextResponse.json({ error: 'The uploaded audio was not found. Retry the upload.' }, { status: 409 });
  const actualSize = Number(stored.metadata?.size ?? 0);
  if (!actualSize || actualSize > MAX_BYTES || actualSize !== Number(beat.file_size_bytes)) return NextResponse.json({ error: 'Uploaded audio size does not match the declared file size.' }, { status: 400 });\n  const actualMime = String(stored.metadata?.mimetype ?? stored.metadata?.contentType ?? '').toLowerCase();\n  if (actualMime && actualMime !== beat.mime_type) return NextResponse.json({ error: 'Uploaded audio MIME type does not match the declared file type.' }, { status: 400 });

  const { error } = await supabase.from('music_beats').update({ status: 'ready', file_size_bytes: actualSize, updated_at: new Date().toISOString() }).eq('id', id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ success: true });
}

export async function DELETE(req: NextRequest) {
  const auth = await requireAdminApi();
  if (auth.response) return auth.response;
  const id = req.nextUrl.searchParams.get('id');
  if (!id) return NextResponse.json({ error: 'Beat id is required.' }, { status: 400 });
  const supabase = createAdminClient();
  const { data: beat, error: fetchError } = await supabase.from('music_beats')
    .select('id,storage_path,uploaded_by').eq('id', id).maybeSingle();
  if (fetchError) return NextResponse.json({ error: fetchError.message }, { status: 500 });
  if (!beat || beat.uploaded_by !== auth.user.id) return NextResponse.json({ error: 'Beat not found.' }, { status: 404 });
  const { error: removeError } = await supabase.storage.from(BUCKET).remove([beat.storage_path]);
  if (removeError) return NextResponse.json({ error: removeError.message }, { status: 500 });
  const { error } = await supabase.from('music_beats').delete().eq('id', id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ success: true });
}
