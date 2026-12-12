import { NextResponse } from 'next/server';
import { requireAdminApi } from '@/lib/require-admin-api';
import { createAdminClient } from '@/lib/supabase-admin';
import { validateUpstreamTemplateSpec } from '@/lib/template-studio/spec-contract.mjs';

export const maxDuration = 30;

export async function GET() {
  const { response } = await requireAdminApi();
  if (response) return response;
  const supabase = createAdminClient();
  const { data, error } = await supabase.from('template_render_jobs')
    .select('id,title,template_id,status,stage,stage_message,video_url,duration_seconds,file_size_bytes,error_message,created_at')
    .order('created_at', { ascending: false }).limit(20);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ jobs: data || [] });
}

export async function POST(req) {
  const { user, response } = await requireAdminApi();
  if (response) return response;
  let body;
  try { body = await req.json(); } catch { return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 }); }

  const templateId = String(body?.templateId || '');
  const title = String(body?.title || '').trim().slice(0, 160);
  if (!title) return NextResponse.json({ error: 'A video title is required.' }, { status: 400 });

  let spec;
  try {
    spec = validateUpstreamTemplateSpec(templateId, body?.spec);
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  const supabase = createAdminClient();
  const { data: asset, error: assetError } = await supabase.from('knowledge_assets').insert({
    keyword: title,
    topic_type: 'curriculum_topic',
    subject: 'general',
    summary: `Template Studio visual video: ${title}`,
    raw_content: JSON.stringify({ templateId, spec }).slice(0, 12000),
    learning_objectives: [], key_concepts: [], definitions: [], examples: [], facts: [],
    common_mistakes: [], sub_topics: [], status: 'draft', source: 'template_studio_upstream',
  }).select('id').single();
  if (assetError) return NextResponse.json({ error: `Knowledge Asset creation failed: ${assetError.message}` }, { status: 500 });

  const { data: job, error } = await supabase.from('template_render_jobs').insert({
    title, template_id: templateId, spec, knowledge_asset_id: asset.id,
    created_by: user.id, status: 'queued', stage: 'queued',
    stage_message: 'Waiting for the upstream renderer worker.',
  }).select('id,status').single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ success: true, jobId: job.id, status: job.status }, { status: 202 });
}

export async function PATCH(req) {
  const { response } = await requireAdminApi();
  if (response) return response;
  let body;
  try { body = await req.json(); } catch { return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 }); }
  if (!body?.id || body.action !== 'retry') {
    return NextResponse.json({ error: 'Provide { id, action: "retry" }.' }, { status: 400 });
  }
  const supabase = createAdminClient();
  const { data, error } = await supabase.from('template_render_jobs')
    .update({
      status: 'queued', stage: 'queued', stage_message: 'Re-queued by admin',
      stage_updated_at: new Date().toISOString(), error_message: null,
      attempt_count: 0, claim_token: null, worker_id: null, claimed_at: null,
      heartbeat_at: null, updated_at: new Date().toISOString(),
    })
    .eq('id', body.id).eq('status', 'failed').select('id').maybeSingle();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  if (!data) return NextResponse.json({ error: 'Only failed jobs can be retried.' }, { status: 409 });
  return NextResponse.json({ success: true, status: 'queued' });
}
