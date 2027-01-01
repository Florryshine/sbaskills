import { NextResponse } from 'next/server';
import { requireAdminApi } from '@/lib/require-admin-api';
import { createAdminClient } from '@/lib/supabase-admin';
import { buildMixedVisualPlan, MIXED_VISUAL_ENGINES } from '@/lib/mixed-visual-studio/orchestrator.mjs';

export const runtime = 'nodejs';
export const maxDuration = 60;

const VOICES = new Set(['host_a', 'host_b', 'host_c', 'host_d']);
const ACTIVE_STATUSES = new Set(['queued', 'planning', 'rendering']);

function jsonError(message, status = 400) {
  return NextResponse.json({ error: message }, { status });
}

export async function GET(request) {
  const { user, response } = await requireAdminApi();
  if (response) return response;
  try {
    const supabase = createAdminClient();
    const url = new URL(request.url);
    const projectId = url.searchParams.get('id');

    if (projectId) {
      const [{ data: project, error: projectError }, { data: jobs, error: jobsError }] = await Promise.all([
        supabase.from('mixed_visual_projects').select('*').eq('id', projectId).maybeSingle(),
        supabase.from('mixed_visual_jobs').select('*').eq('project_id', projectId).order('created_at', { ascending: false }).limit(20),
      ]);
      if (projectError) return jsonError(projectError.message, 500);
      if (!project) return jsonError('Mixed visual project not found.', 404);
      if (jobsError) return jsonError(jobsError.message, 500);
      return NextResponse.json({ project, jobs: jobs || [] });
    }

    const [{ data: projects, error }, { data: workers, error: workerError }] = await Promise.all([
      supabase.from('mixed_visual_projects')
        .select('id,title,topic,status,stage,stage_message,progress,current_segment,total_segments,plan,error_message,video_url,video_size_bytes,duration_seconds,created_at,updated_at')
        .order('created_at', { ascending: false }).limit(50),
      supabase.from('mixed_visual_workers').select('worker_id,last_seen_at,current_job_id,info')
        .order('last_seen_at', { ascending: false }).limit(10),
    ]);
    if (error) return jsonError(error.message, 500);
    if (workerError && !/relation .* does not exist|PGRST205/i.test(workerError.message)) {
      return jsonError(workerError.message, 500);
    }
    return NextResponse.json({ projects: projects || [], workers: workers || [], userId: user.id });
  } catch (error) {
    console.error('[mixed-visual-studio] GET failed:', error);
    return jsonError(error.message || 'Could not load Mixed Visual Studio.', 500);
  }
}

export async function POST(request) {
  const { user, response } = await requireAdminApi();
  if (response) return response;
  try {
    const body = await request.json();
    const supabase = createAdminClient();
    const action = body.action || 'create';

    if (action === 'create') {
      const topic = String(body.topic || '').trim().slice(0, 300);
      const script = String(body.script || '').trim().slice(0, 20000);
      const source = script.length >= 60 ? 'script' : 'topic';
      if (source === 'topic' && topic.length < 3) return jsonError('A topic is required.');
      const rawTarget = Number(body.targetDurationSeconds);
      const targetDurationSeconds = Number.isFinite(rawTarget) && rawTarget >= 20 && rawTarget <= 600 ? Math.round(rawTarget) : null;
      if (body.targetDurationSeconds != null && targetDurationSeconds === null) {
        return jsonError('Target duration must be between 20 seconds and 10 minutes.');
      }
      const voiceId = VOICES.has(body.voiceId) ? body.voiceId : 'host_a';

      const { data: project, error: projectError } = await supabase
        .from('mixed_visual_projects')
        .insert({
          title: (topic || script.split(/(?<=[.!?])\s/)[0] || 'Mixed engine video').slice(0, 180),
          topic: topic || 'Mixed engine video',
          source,
          script_text: source === 'script' ? script : null,
          target_duration_seconds: targetDurationSeconds,
          orientation: '9:16',
          voice_id: voiceId,
          status: 'queued', stage: 'queued',
          stage_message: 'Waiting for the multi-engine planner...',
          created_by: user.id,
        })
        .select('*').single();
      if (projectError) return jsonError(projectError.message, 500);

      const { data: job, error: jobError } = await supabase
        .from('mixed_visual_jobs')
        .insert({
          project_id: project.id, job_type: 'plan', status: 'queued', stage: 'queued',
          stage_message: 'Waiting for the multi-engine planner...', payload: {}, created_by: user.id,
        })
        .select('*').single();
      if (jobError) {
        await supabase.from('mixed_visual_projects').delete().eq('id', project.id);
        return jsonError(jobError.message, 500);
      }
      return NextResponse.json({ project, job }, { status: 201 });
    }

    if (action === 'validate-plan') {
      // Validates a manual segment plan without creating anything.
      const plan = buildMixedVisualPlan({ topic: body.topic, segments: body.segments });
      return NextResponse.json({ plan });
    }

    if (action === 'enqueue') {
      const projectId = String(body.projectId || '');
      const jobType = String(body.jobType || '');
      if (!projectId || !['plan', 'render'].includes(jobType)) return jsonError('A valid projectId and jobType are required.');
      const { data: project, error: projectError } = await supabase
        .from('mixed_visual_projects').select('id,status,segments').eq('id', projectId).maybeSingle();
      if (projectError) return jsonError(projectError.message, 500);
      if (!project) return jsonError('Mixed visual project not found.', 404);
      if (jobType === 'render' && (!Array.isArray(project.segments) || project.segments.length < 2)) {
        return jsonError('Generate the segment plan before rendering.');
      }
      const { data: active, error: activeError } = await supabase
        .from('mixed_visual_jobs').select('id,status').eq('project_id', projectId)
        .eq('job_type', jobType).in('status', ['queued', 'processing']).limit(1);
      if (activeError) return jsonError(activeError.message, 500);
      if (active?.length) return jsonError('A job of this type is already queued or processing.', 409);

      const { data: job, error: jobError } = await supabase.from('mixed_visual_jobs').insert({
        project_id: projectId, job_type: jobType, status: 'queued', stage: 'queued',
        stage_message: 'Waiting for a Mixed Visual worker...', created_by: user.id,
        payload: body.payload && typeof body.payload === 'object' ? body.payload : {},
      }).select('*').single();
      if (jobError) return jsonError(jobError.message, 500);

      await supabase.from('mixed_visual_projects').update({
        status: 'queued', stage: 'queued', progress: 0,
        stage_message: 'Waiting for a Mixed Visual worker...',
        error_message: null, updated_at: new Date().toISOString(),
      }).eq('id', projectId);
      return NextResponse.json({ job }, { status: 202 });
    }

    return jsonError('Unsupported action.');
  } catch (error) {
    console.error('[mixed-visual-studio] POST failed:', error);
    return jsonError(error.message || 'Could not create the Mixed Visual job.', 500);
  }
}

export async function DELETE(request) {
  const { user, response } = await requireAdminApi();
  if (response) return response;
  try {
    const url = new URL(request.url);
    const projectId = url.searchParams.get('id');
    if (!projectId) return jsonError('id query parameter is required.');
    const supabase = createAdminClient();
    const { error } = await supabase.from('mixed_visual_projects').delete().eq('id', projectId);
    if (error) return jsonError(error.message, 500);
    return NextResponse.json({ deleted: true });
  } catch (error) {
    console.error('[mixed-visual-studio] DELETE failed:', error);
    return jsonError(error.message || 'Could not delete the project.', 500);
  }
}
