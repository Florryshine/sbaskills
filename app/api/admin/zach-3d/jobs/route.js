import { NextResponse } from 'next/server';
import { requireAdminApi } from '@/lib/require-admin-api';
import { createAdminClient } from '@/lib/supabase-admin';
import { validateZachGenerationRequest } from '@/lib/zach-3d/scene-contract.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request) {
  const { response } = await requireAdminApi();
  if (response) return response;
  const supabase = createAdminClient();
  const id = new URL(request.url).searchParams.get('id');
  if (id) {
    const { data, error } = await supabase.from('upstream_template_jobs').select('*,error_details:error_message').eq('id', id).eq('template_id', 'zach-d-films').maybeSingle();
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    if (!data) return NextResponse.json({ error: 'Zach 3D job not found.' }, { status: 404 });
    return NextResponse.json({ job: data });
  }
  const { data, error } = await supabase.from('upstream_template_jobs')
    .select('id,topic,status,stage,progress,stage_message,current_scene,total_scenes,video_url,duration_seconds,error_details:error_message,attempt_count,created_at,completed_at')
    .eq('template_id', 'zach-d-films').order('created_at', { ascending: false }).limit(30);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ jobs: data || [] });
}

export async function POST(request) {
  const { user, response } = await requireAdminApi();
  if (response) return response;
  let body;
  try { body = await request.json(); } catch { return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 }); }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return NextResponse.json({ error: 'A JSON object is required.' }, { status: 400 });
  let generation;
  try {
    generation = validateZachGenerationRequest({
      topic: body.topic,
      durationSeconds: body.durationSeconds,
      aspectRatio: body.aspectRatio,
      resolution: body.resolution,
      fps: body.fps,
      speechRateWpm: body.speechRateWpm,
      audience: body.audience,
      voiceId: body.voiceId,
      visualStyle: body.visualStyle,
      inputMode: body.inputMode,
      productionMode: body.productionMode,
      renderProfile: body.renderProfile,
    });
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  const idempotencyKey = typeof body.idempotencyKey === 'string' ? body.idempotencyKey.trim().slice(0, 120) : null;
  const supabase = createAdminClient();
  if (idempotencyKey) {
    const { data: existing } = await supabase.from('upstream_template_jobs').select('id,status,stage,progress,created_at')
      .eq('idempotency_key', idempotencyKey).eq('created_by', user.id).eq('template_id', 'zach-d-films').maybeSingle();
    if (existing) return NextResponse.json({ job: existing, reused: true }, { status: 200 });
  }
  const { data, error } = await supabase.from('upstream_template_jobs').insert({
    template_id: 'zach-d-films',
    title: generation.topic.slice(0, 160),
    spec: generation,
    created_by: user.id,
    idempotency_key: idempotencyKey,
    topic: generation.topic,
    request: generation,
    status: 'queued',
    stage: 'queued',
    progress: 0,
    stage_message: 'Waiting for the Zach 3D renderer worker.',
  }).select('id,topic,status,stage,progress,stage_message,created_at').single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  const dispatchToken = process.env.GITHUB_DISPATCH_TOKEN;
  if (dispatchToken) {
    const repo = process.env.GITHUB_REPO || 'Florryshine/sbaskills';
    const ref = process.env.GITHUB_BRANCH || 'master';
    try {
      const dispatch = await fetch('https://api.github.com/repos/' + repo + '/actions/workflows/zach-3d-worker.yml/dispatches', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + dispatchToken, Accept: 'application/vnd.github+json', 'Content-Type': 'application/json' },
        body: JSON.stringify({ ref }),
        signal: AbortSignal.timeout(8000),
      });
      if (!dispatch.ok) console.warn('[zach-3d/jobs] worker dispatch deferred to scheduled queue poll:', dispatch.status);
    } catch (dispatchError) {
      console.warn('[zach-3d/jobs] worker dispatch deferred to scheduled queue poll:', dispatchError.message);
    }
  }
  return NextResponse.json({ job: data }, { status: 202 });
}
