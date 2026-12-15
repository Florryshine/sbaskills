import { NextResponse } from 'next/server';
import { requireAdminApi } from '@/lib/require-admin-api';
import { createAdminClient } from '@/lib/supabase-admin';
import { validateStickFigureRequest } from '@/lib/stick-figure/scene-contract.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request) {
  const { response } = await requireAdminApi();
  if (response) return response;
  const supabase = createAdminClient();
  const id = new URL(request.url).searchParams.get('id');
  if (id) {
    const { data, error } = await supabase.from('upstream_template_jobs').select('*')
      .eq('id', id).eq('template_id', 'stick-figure').maybeSingle();
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    if (!data) return NextResponse.json({ error: 'Stick Figure job not found.' }, { status: 404 });
    return NextResponse.json({ job: data });
  }
  const [{data,error},{data:knowledgeAssets}] = await Promise.all([
    supabase.from('upstream_template_jobs')
      .select('id,topic,title,status,stage,progress,stage_message,video_url,duration_seconds,error_message,attempt_count,created_at,completed_at,approved_at')
      .eq('template_id','stick-figure').order('created_at',{ascending:false}).limit(30),
    supabase.from('knowledge_assets').select('id,keyword,subject,summary').order('created_at',{ascending:false}).limit(100),
  ]);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ jobs: data || [], knowledgeAssets: knowledgeAssets || [] });
}

export async function POST(request) {
  const { user, response } = await requireAdminApi();
  if (response) return response;
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== 'object' || Array.isArray(body)) return NextResponse.json({ error: 'A JSON object is required.' }, { status: 400 });
  let generation;
  try { generation = validateStickFigureRequest(body); }
  catch (error) { return NextResponse.json({ error: error.message }, { status: 400 }); }

  const idempotencyKey = typeof body.idempotencyKey === 'string' ? body.idempotencyKey.trim().slice(0, 120) : null;
  const supabase = createAdminClient();
  if (idempotencyKey) {
    const { data: existing } = await supabase.from('upstream_template_jobs')
      .select('id,status,stage,progress,created_at').eq('template_id','stick-figure')
      .eq('created_by',user.id).eq('idempotency_key',idempotencyKey).maybeSingle();
    if (existing) return NextResponse.json({ job: existing, reused: true });
  }
  if (generation.knowledgeAssetId) {
    const { data, error } = await supabase.from('knowledge_assets').select('id')
      .eq('id',generation.knowledgeAssetId).maybeSingle();
    if (error || !data) return NextResponse.json({ error: 'Selected Knowledge Asset was not found.' }, { status: 404 });
  }
  const { data, error } = await supabase.from('upstream_template_jobs').insert({
    template_id:'stick-figure', title:generation.topic.slice(0,160), topic:generation.topic, knowledge_asset_id:generation.knowledgeAssetId,
    spec:generation, request:generation, created_by:user.id, idempotency_key:idempotencyKey,
    status:'queued', stage:'queued', progress:0,
    stage_message:'Waiting for the Stick Figure story planner worker.',
  }).select('id,topic,title,status,stage,progress,stage_message,created_at').single();
  if (error) return NextResponse.json({ error:error.message }, { status:500 });
  return NextResponse.json({ job:data }, { status:202 });
}

export async function PATCH(request) {
  const { user, response } = await requireAdminApi();
  if (response) return response;
  const body = await request.json().catch(() => ({}));
  if (!body || typeof body !== 'object' || Array.isArray(body) || !body.id) return NextResponse.json({ error:'Job ID and action are required.' }, { status:400 });
  const supabase=createAdminClient(), now=new Date().toISOString();
  if (body.action==='approve') {
    const { data,error }=await supabase.from('upstream_template_jobs').update({
      status:'queued',stage:'queued',progress:20,stage_message:'Story approved. Waiting for the Stick Figure render worker.',
      approved_at:now,approved_by:user.id,error_message:null,updated_at:now,
    }).eq('id',body.id).eq('template_id','stick-figure').eq('status','awaiting_review')
      .not('scene_plan','is',null).not('script','is',null).select('id,status,stage,progress,stage_message').maybeSingle();
    if(error)return NextResponse.json({error:error.message},{status:500});
    if(!data)return NextResponse.json({error:'This job is not ready for approval. Refresh the job and try again.'},{status:409});
    return NextResponse.json({job:data});
  }
  if(body.action==='retry') {
    const { data,error }=await supabase.from('upstream_template_jobs').update({
      status:'queued',stage:'queued',progress:0,stage_message:'Queued for retry.',error_message:null,
      attempt_count:0,claim_token:null,worker_id:null,claimed_at:null,heartbeat_at:null,
      cancel_requested:false,completed_at:null,updated_at:now,
    }).eq('id',body.id).eq('template_id','stick-figure').eq('status','failed')
      .select('id,status,stage,progress,stage_message').maybeSingle();
    if(error)return NextResponse.json({error:error.message},{status:500});
    if(!data)return NextResponse.json({error:'Only failed jobs can be retried.'},{status:409});
    return NextResponse.json({job:data});
  }
  if(body.action==='cancel') {
    const { data,error }=await supabase.from('upstream_template_jobs').update({
      status:'cancelled',stage:'cancelled',cancel_requested:true,stage_message:'Cancellation requested by administrator.',
      claim_token:null,updated_at:now,
    }).eq('id',body.id).eq('template_id','stick-figure').in('status',['queued','processing','awaiting_review'])
      .select('id,status,stage').maybeSingle();
    if(error)return NextResponse.json({error:error.message},{status:500});
    if(!data)return NextResponse.json({error:'Job is no longer cancellable.'},{status:409});
    return NextResponse.json({job:data});
  }
  return NextResponse.json({error:'Action must be approve, retry or cancel.'},{status:400});
}
