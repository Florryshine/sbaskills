import { NextRequest, NextResponse } from 'next/server';
import { requireAdminApi } from '@/lib/require-admin-api';
import { createAdminClient } from '@/lib/supabase-admin';

export const dynamic = 'force-dynamic';

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

export async function GET() {
  const auth = await requireAdminApi();
  if (auth.response) return auth.response;
  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from('music_render_jobs')
    .select('id,title,topic,status,stage,stage_message,progress,attempt_count,max_attempts,audio_url,video_url,error_message,created_at,updated_at,completed_at,content_asset_id,generation_mode,worker_pool,generated_audio_url,generated_audio_storage_path,audio_storage_path,generation_metadata,audio_stems,audio_exports,audio_mastering_metadata,payload')
    .order('created_at', { ascending: false })
    .limit(50);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  const neuralEnabledByConfig = process.env.MUSIC_STUDIO_NEURAL_ENABLED === 'true';
  const { data: workers } = await supabase.from('music_render_workers')
    .select('worker_id,last_seen_at,info')
    .gt('last_seen_at', new Date(Date.now() - 90000).toISOString());
  const gpuWorkerOnline = (workers ?? []).some((worker) =>
    (worker.info as Record<string, unknown> | null)?.pool === 'gpu_music'
  );
  return NextResponse.json({
    jobs: (data ?? []).map((job) => ({
      ...job,
      timeline_verification: isRecord(job.payload) && isRecord(job.payload.timeline_verification)
        ? job.payload.timeline_verification
        : null,
      payload: undefined,
    })),
    capabilities: { neuralEnabled: neuralEnabledByConfig && gpuWorkerOnline, gpuWorkerOnline },
  });
}

export async function POST(req: NextRequest) {
  const auth = await requireAdminApi();
  if (auth.response) return auth.response;
  let body: Record<string, unknown>;
  try {
    const parsed = await req.json();
    if (!isRecord(parsed)) throw new Error('Expected an object');
    body = parsed;
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const spec = body.spec;
  const settings = body.settings;
  const contentAssetId = typeof body.contentAssetId === 'string' ? body.contentAssetId : '';
  const title = typeof body.title === 'string' ? body.title.trim().slice(0, 160) : '';
  const topic = typeof body.topic === 'string' ? body.topic.trim().slice(0, 240) : '';
  if (body.generationMode != null && !['procedural', 'ace_step'].includes(String(body.generationMode))) {
    return NextResponse.json({ error: 'Unsupported music generation mode.' }, { status: 400 });
  }
  const generationMode = body.generationMode === 'ace_step' ? 'ace_step' : 'procedural';
  const supabase = createAdminClient();
  if (generationMode === 'ace_step') {
    if (process.env.MUSIC_STUDIO_NEURAL_ENABLED !== 'true') {
      return NextResponse.json({ error: 'ACE-Step neural generation is not enabled yet. The GPU worker must be deployed and healthy first.' }, { status: 503 });
    }
    const { data: gpuWorkers, error: workerError } = await supabase.from('music_render_workers')
      .select('worker_id,info')
      .gt('last_seen_at', new Date(Date.now() - 90000).toISOString());
    if (workerError) return NextResponse.json({ error: workerError.message }, { status: 500 });
    const gpuOnline = (gpuWorkers ?? []).some((worker) =>
      (worker.info as Record<string, unknown> | null)?.pool === 'gpu_music'
    );
    if (!gpuOnline) return NextResponse.json({ error: 'The ACE-Step GPU worker is offline. Start the worker and confirm its ACE-Step API health before queueing.' }, { status: 503 });
  }
  if (!isRecord(spec) || !isRecord(settings) || !contentAssetId || !title || !topic) {
    return NextResponse.json({ error: 'A saved script, SongSpec, Studio settings, title and topic are required.' }, { status: 400 });
  }
  if (!Array.isArray(spec.sections) || typeof spec.tempoBpm !== 'number' || !spec.sections.length) {
    return NextResponse.json({ error: 'SongSpec is incomplete or invalid.' }, { status: 400 });
  }

  const { data: asset, error: assetError } = await supabase
    .from('content_assets').select('id,asset_type').eq('id', contentAssetId).maybeSingle();
  if (assetError) return NextResponse.json({ error: assetError.message }, { status: 500 });
  if (!asset || asset.asset_type !== 'music_video') {
    return NextResponse.json({ error: 'Save this song script before starting background rendering.' }, { status: 404 });
  }

  const { data: activeJob, error: activeError } = await supabase.from('music_render_jobs')
    .select('id,title,status,stage,progress,created_at,generation_mode')
    .eq('content_asset_id', contentAssetId)
    .in('status', ['queued', 'processing'])
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (activeError) return NextResponse.json({ error: activeError.message }, { status: 500 });
  if (activeJob && activeJob.generation_mode && activeJob.generation_mode !== generationMode) {
    return NextResponse.json({ error: 'A different audio engine is already processing this song. Wait for it to finish before starting another render.' }, { status: 409 });
  }
  if (activeJob) return NextResponse.json({ success: true, existing: true, job: activeJob }, { status: 202 });

  const { data, error } = await supabase.from('music_render_jobs').insert({
    content_asset_id: contentAssetId,
    title,
    topic,
    payload: { spec, settings },
    generation_mode: generationMode,
    worker_pool: generationMode === 'ace_step' ? 'gpu_music' : 'cpu_render',
    status: 'queued',
    stage: 'queued',
    stage_message: 'Waiting for a background renderer',
    progress: 0,
    attempt_count: 0,
    max_attempts: generationMode === 'ace_step' ? 5 : 3,
  }).select('id,title,status,stage,progress,created_at').single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ success: true, job: data }, { status: 202 });
}
