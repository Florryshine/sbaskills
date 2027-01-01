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
  const [{ data, error }, { data: workers, error: workersError }] = await Promise.all([
    supabase.from('upstream_template_jobs')
      .select('id,topic,status,stage,progress,stage_message,current_scene,total_scenes,video_url,duration_seconds,error_details:error_message,attempt_count,created_at,completed_at')
      .eq('template_id', 'zach-d-films').order('created_at', { ascending: false }).limit(30),
    supabase.from('zach_3d_workers').select('worker_id,last_seen_at,current_job_id,info')
      .order('last_seen_at', { ascending: false }).limit(10),
  ]);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  // The workers table is created by 20270101060000_zach_3d_queue_observability.sql;
  // treat a missing table as "no worker has ever registered" instead of failing
  // the whole studio list.
  if (workersError && !/relation .* does not exist|PGRST205/i.test(workersError.message)) {
    console.warn('[zach-3d/jobs] worker liveness unavailable:', workersError.message);
  }
  return NextResponse.json({ jobs: data || [], workers: workers || [] });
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
  const dispatchToken = process.env.GITHUB_DISPATCH_TOKEN;
  const dispatchMode = dispatchToken ? 'dispatched' : 'scheduled-poll';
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
    stage_message: dispatchToken
      ? 'Queued — dispatching the Zach 3D renderer now.'
      : 'Queued — the scheduled Zach 3D renderer poll picks this up within ~5 minutes.',
  }).select('id,topic,status,stage,progress,stage_message,created_at').single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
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
  } else {
    // Be explicit: without a dispatch token the job still runs, but only on
    // the workflow schedule. Previously this was invisible to the operator.
    console.warn('[zach-3d/jobs] GITHUB_DISPATCH_TOKEN is not set; the job will wait for the scheduled worker poll.');
  }
  return NextResponse.json({ job: data, dispatch: dispatchMode }, { status: 202 });
}
