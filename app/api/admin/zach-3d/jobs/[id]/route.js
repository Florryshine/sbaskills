import { NextResponse } from 'next/server';
import { requireAdminApi } from '@/lib/require-admin-api';
import { createAdminClient } from '@/lib/supabase-admin';
import { validateZachScript } from '@/lib/zach-3d/pipeline.mjs';
import { validateZachScenePlan } from '@/lib/zach-3d/scene-contract.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function PATCH(request, { params }) {
  const { user, response } = await requireAdminApi();
  if (response) return response;
  const id = params?.id;
  if (!id) return NextResponse.json({ error: 'Job ID is required.' }, { status: 400 });
  const parsedBody = await request.json().catch(() => ({}));
  const body = parsedBody && typeof parsedBody === 'object' && !Array.isArray(parsedBody) ? parsedBody : {};
  const action = body.action;
  const supabase = createAdminClient();
  if (action === 'approve') {
    const { data: existing, error: readError } = await supabase.from('upstream_template_jobs')
      .select('id,status,request,template_id').eq('id', id).eq('template_id', 'zach-d-films').maybeSingle();
    if (readError) return NextResponse.json({ error: readError.message }, { status: 500 });
    if (!existing || existing.status !== 'awaiting_review') return NextResponse.json({ error: 'This job is not waiting for review.' }, { status: 409 });
    let script, scenePlan;
    try {
      script = validateZachScript(body.script, existing.request.durationSeconds, existing.request.speechRateWpm, existing.request.productionMode ? existing.request.productionType : null);
      scenePlan = validateZachScenePlan(body.scenePlan);
      if (Boolean(existing.request?.productionMode) !== (scenePlan.version === 2)) throw new Error('Scene plan version does not match the original production mode.');
      if (existing.request?.productionMode && scenePlan.productionType !== existing.request.productionType) throw new Error('Scene plan productionType does not match the classified topic.');
      if (script.title !== scenePlan.title) throw new Error('Script and scene plan titles must match.');
      if (scenePlan.aspectRatio !== existing.request.aspectRatio || scenePlan.fps !== existing.request.fps || scenePlan.resolution !== existing.request.resolution || scenePlan.visualStyle !== existing.request.visualStyle) throw new Error('Scene plan output settings do not match the original request.');
      if (scenePlan.durationSeconds > existing.request.durationSeconds * 1.2) throw new Error('Scene plan exceeds the requested maximum runtime.');
      const normalize = value => String(value).toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
      const sceneNarration = scenePlan.scenes.map(scene => scene.narration).join(' ');
      if (normalize(sceneNarration) !== normalize(script.narration)) throw new Error('Scene narration must match the approved script in order. Regenerate the scene plan after changing narration.');
    } catch (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    const { data, error } = await supabase.from('upstream_template_jobs').update({
      script, scene_plan: scenePlan, status: 'queued', stage: 'queued', progress: 20,
      stage_message: 'Approved. Waiting for the Zach 3D render worker.',
      approved_at: new Date().toISOString(), approved_by: user.id,
      error_message: null, cancel_requested: false, updated_at: new Date().toISOString(),
    }).eq('id', id).eq('template_id', 'zach-d-films').eq('status', 'awaiting_review')
      .select('id,status,stage,progress,stage_message').maybeSingle();
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    if (!data) return NextResponse.json({ error: 'Job review state changed. Refresh and try again.' }, { status: 409 });
    return NextResponse.json({ job: data });
  }
  if (action === 'retry') {
    const { data, error } = await supabase.from('upstream_template_jobs')
      .update({ status: 'queued', stage: 'queued', progress: 0, stage_message: 'Queued for retry.', error_message: null, attempt_count: 0, claim_token: null, worker_id: null, claimed_at: null, heartbeat_at: null, cancel_requested: false, completed_at: null, updated_at: new Date().toISOString() })
      .eq('id', id).eq('template_id', 'zach-d-films').eq('status', 'failed')
      .select('id,status,stage,progress,stage_message').maybeSingle();
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    if (!data) return NextResponse.json({ error: 'Only failed jobs can be retried.' }, { status: 409 });
    return NextResponse.json({ job: data });
  }
  if (action === 'cancel') {
    const { data, error } = await supabase.from('upstream_template_jobs')
      .update({ status: 'cancelled', cancel_requested: true, stage: 'cancelled', stage_message: 'Cancellation requested by administrator.', claim_token: null, updated_at: new Date().toISOString() })
      .eq('id', id).eq('template_id', 'zach-d-films').in('status', ['queued', 'processing', 'awaiting_review'])
      .select('id,status,stage').maybeSingle();
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    if (!data) return NextResponse.json({ error: 'Job is no longer cancellable.' }, { status: 409 });
    return NextResponse.json({ job: data });
  }
  return NextResponse.json({ error: 'Action must be approve, retry or cancel.' }, { status: 400 });
}
