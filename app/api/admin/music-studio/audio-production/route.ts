import { NextRequest, NextResponse } from 'next/server';
import { requireAdminApi } from '@/lib/require-admin-api';
import { createAdminClient } from '@/lib/supabase-admin';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type TrackInput = {
  bucket?: unknown;
  storage_path?: unknown;
  role?: unknown;
  settings?: unknown;
};

function object(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function cleanTrack(value: TrackInput, index: number) {
  const bucket = value.bucket === 'music-studio-beats' || value.bucket === 'music-studio-media' || value.bucket === 'lesson-videos'
    ? value.bucket : '';
  const storagePath = typeof value.storage_path === 'string' ? value.storage_path.trim() : '';
  if (!bucket || !storagePath || storagePath.startsWith('/') || storagePath.split('/').includes('..')) return null;
  const input = object(value.settings) ? value.settings : {};
  const settings = {
    bpm: input.bpm == null || input.bpm === '' ? null : Number(input.bpm),
    gain_db: Number(input.gain_db ?? 0),
    offset_ms: Number(input.offset_ms ?? 0),
    pan: Number(input.pan ?? 0),
    pitch_shift_semitones: Number(input.pitch_shift_semitones ?? 0),
    auto_detect_bpm: input.auto_detect_bpm === true,
    analyze_music: input.analyze_music !== false,
  };
  if (settings.bpm !== null && (!Number.isFinite(settings.bpm) || settings.bpm < 40 || settings.bpm > 240)) return null;
  if (!Number.isFinite(settings.gain_db) || settings.gain_db < -24 || settings.gain_db > 12) return null;
  if (!Number.isInteger(settings.offset_ms) || Math.abs(settings.offset_ms) > 30000) return null;
  if (!Number.isFinite(settings.pan) || settings.pan < -1 || settings.pan > 1) return null;
  if (!Number.isFinite(settings.pitch_shift_semitones) || settings.pitch_shift_semitones < -6 || settings.pitch_shift_semitones > 6) return null;
  return { bucket, storage_path: storagePath, role: String(value.role || `track-${index + 1}`).slice(0, 40), settings };
}

export async function POST(req: NextRequest) {
  const auth = await requireAdminApi();
  if (auth.response) return auth.response;

  let body: Record<string, unknown>;
  try {
    const parsed = await req.json();
    if (!object(parsed)) throw new Error('Expected object');
    body = parsed;
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 });
  }

  const contentAssetId = typeof body.contentAssetId === 'string' ? body.contentAssetId : '';
  const title = typeof body.title === 'string' ? body.title.trim().slice(0, 160) : '';
  const topic = typeof body.topic === 'string' ? body.topic.trim().slice(0, 240) : '';
  const rawTracks = Array.isArray(body.tracks) ? body.tracks : [];
  const tracks = rawTracks.map((track, index) => object(track) ? cleanTrack(track as TrackInput, index) : null);
  if (!contentAssetId || !title || !topic || tracks.length < 1 || tracks.length > 16 || tracks.some((track) => !track)) {
    return NextResponse.json({ error: 'A saved song, title, topic and 1–16 valid source tracks are required.' }, { status: 400 });
  }

  const rawOptions = object(body.options) ? body.options : {};
  const targetBpm = rawOptions.target_bpm == null || rawOptions.target_bpm === '' ? null : Number(rawOptions.target_bpm);
  if (targetBpm !== null && (!Number.isFinite(targetBpm) || targetBpm < 40 || targetBpm > 240)) {
    return NextResponse.json({ error: 'Target BPM must be between 40 and 240.' }, { status: 400 });
  }

  const supabase = createAdminClient();
  const { data: asset, error: assetError } = await supabase.from('content_assets')
    .select('id,asset_type').eq('id', contentAssetId).maybeSingle();
  if (assetError) return NextResponse.json({ error: assetError.message }, { status: 500 });
  if (!asset || asset.asset_type !== 'music_video') {
    return NextResponse.json({ error: 'Save this song as a Music Studio project before mixing.' }, { status: 404 });
  }

  // Resolve every source against an existing SBA row; clients cannot ask the worker
  // to fetch arbitrary object paths in the buckets.
  for (const track of tracks as NonNullable<typeof tracks[number]>[]) {
    if (track.bucket === 'music-studio-beats') {
      const { data, error } = await supabase.from('music_beats').select('id')
        .eq('storage_path', track.storage_path).eq('status', 'ready').maybeSingle();
      if (error) return NextResponse.json({ error: error.message }, { status: 500 });
      if (!data) return NextResponse.json({ error: 'A selected beat is missing or not ready.' }, { status: 404 });
    } else {
      const [{ data: media, error: mediaError }, { data: generated, error: generatedError }, { data: mastered, error: masteredError }] = await Promise.all([
        supabase.from('media_files').select('id').eq('storage_path', track.storage_path).limit(1).maybeSingle(),
        supabase.from('music_render_jobs').select('id').eq('generated_audio_storage_path', track.storage_path).limit(1).maybeSingle(),
        supabase.from('music_render_jobs').select('id').eq('audio_storage_path', track.storage_path).limit(1).maybeSingle(),
      ]);
      if (mediaError || generatedError || masteredError) {
        return NextResponse.json({ error: mediaError?.message || generatedError?.message || masteredError?.message }, { status: 500 });
      }
      const sourceExists = track.bucket === 'lesson-videos' ? Boolean(media)
        : track.bucket === 'music-studio-media' ? Boolean(generated || mastered) : false;
      if (!sourceExists) return NextResponse.json({ error: 'The selected audio source does not belong to the requested SBA storage bucket.' }, { status: 404 });
    }
  }

  const { data: active, error: activeError } = await supabase.from('music_render_jobs')
    .select('id,title,status,stage,progress,created_at')
    .eq('content_asset_id', contentAssetId).eq('generation_mode', 'audio_production')
    .in('status', ['queued', 'processing']).order('created_at', { ascending: false })
    .limit(1).maybeSingle();
  if (activeError) return NextResponse.json({ error: activeError.message }, { status: 500 });
  if (active) return NextResponse.json({ success: true, existing: true, job: active }, { status: 202 });

  const { data: job, error } = await supabase.from('music_render_jobs').insert({
    content_asset_id: contentAssetId, title, topic,
    payload: { tracks, options: { target_bpm: targetBpm } },
    generation_mode: 'audio_production', worker_pool: 'cpu_audio',
    status: 'queued', stage: 'queued', stage_message: 'Waiting for the CPU audio production worker',
    progress: 0, attempt_count: 0, max_attempts: 3,
  }).select('id,title,status,stage,progress,created_at').single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ success: true, job }, { status: 202 });
}
