import { NextResponse } from 'next/server';
import { requireAdminApi } from '@/lib/require-admin-api';
import { createAdminClient } from '@/lib/supabase-admin';

export const runtime = 'nodejs';
export const maxDuration = 60;

const ORIENTATIONS = new Set(['9:16', '16:9', '1:1']);
const PRESETS = new Set(['impact', 'editorial', 'neon', 'minimal', 'cinematic']);
const ANIMATIONS = new Set(['auto', 'pop', 'wave', 'slam', 'bounce', 'spin', 'float', 'drop', 'rise']);
const VOICES = new Set(['host_a', 'host_b', 'host_c', 'host_d', 'host_e', 'host_f']);
const INPUT_MODES = new Set(['topic', 'message', 'script']);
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
        supabase.from('text_animation_projects').select('*').eq('id', projectId).maybeSingle(),
        supabase.from('text_animation_jobs').select('*').eq('project_id', projectId).order('created_at', { ascending: false }).limit(20),
      ]);
      if (projectError) return jsonError(projectError.message, 500);
      if (!project) return jsonError('Text animation project not found.', 404);
      if (jobsError) return jsonError(jobsError.message, 500);
      return NextResponse.json({ project, jobs: jobs || [] });
    }

    const [{ data: projects, error }, { data: workers, error: workerError }] = await Promise.all([
      supabase.from('text_animation_projects')
        .select('id,title,topic,source,input_mode,preset,animation,orientation,voice_id,subtitles,target_duration_seconds,status,stage,stage_message,progress,error_message,video_url,video_size_bytes,duration_seconds,created_at,updated_at')
        .order('created_at', { ascending: false }).limit(50),
      supabase.from('text_animation_workers').select('worker_id,last_seen_at,current_job_id,info')
        .order('last_seen_at', { ascending: false }).limit(10),
    ]);
    if (error) return jsonError(error.message, 500);
    if (workerError && !/relation .* does not exist|PGRST205/i.test(workerError.message)) {
      return jsonError(workerError.message, 500);
    }
    return NextResponse.json({ projects: projects || [], workers: workers || [], userId: user.id });
  } catch (error) {
    console.error('[text-animations] GET failed:', error);
    return jsonError(error.message || 'Could not load Text Animations.', 500);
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
      const inputMode = INPUT_MODES.has(body.inputMode) ? body.inputMode : 'topic';
      const inputText = String(body.text || body.topic || body.message || '').trim().slice(0, 12000);
      const script = String(body.script || '').trim().slice(0, 12000);
      if (inputMode === 'script') {
        if (script.length < 20) return jsonError('Supply the script (at least a few sentences).');
      } else if (inputText.length < 3) {
        return jsonError(inputMode === 'message' ? 'Supply the motivational message.' : 'Supply a topic.');
      }
      const rawTarget = Number(body.targetDurationSeconds);
      const targetDurationSeconds = Number.isFinite(rawTarget) && rawTarget >= 15 && rawTarget <= 600 ? Math.round(rawTarget) : null;
      if (body.targetDurationSeconds != null && targetDurationSeconds === null) {
        return jsonError('Target duration must be between 15 seconds and 10 minutes.');
      }
      const preset = PRESETS.has(body.preset) ? body.preset : 'impact';
      const animation = ANIMATIONS.has(body.animation) ? body.animation : 'auto';
      const orientation = ORIENTATIONS.has(body.orientation) ? body.orientation : '9:16';
      const voiceId = VOICES.has(body.voiceId) ? body.voiceId : 'host_a';
      const title = String(body.title || '').trim().slice(0, 180)
        || (inputMode === 'message' ? 'Motivational reel' : inputMode === 'script' ? (script.split(/(?<=[.!?])\s/)[0] || 'Text animation').slice(0, 180) : inputText.slice(0, 180));

      const { data: project, error: projectError } = await supabase
        .from('text_animation_projects')
        .insert({
          title,
          topic: inputMode === 'topic' ? inputText.slice(0, 300) : null,
          input_mode: inputMode,
          input_text: inputText || null,
          script_text: inputMode === 'script' ? script : null,
          source: inputMode,
          target_duration_seconds: targetDurationSeconds,
          preset,
          animation,
          orientation,
          voice_id: voiceId,
          subtitles: body.subtitles !== false,
          brand_line: String(body.brandLine || 'Shiney Brain Academy').slice(0, 120),
          status: 'queued',
          stage: 'queued',
          stage_message: 'Waiting for the storyboard planner...',
          created_by: user.id,
        })
        .select('*').single();
      if (projectError) return jsonError(projectError.message, 500);

      const { data: job, error: jobError } = await supabase
        .from('text_animation_jobs')
        .insert({
          project_id: project.id,
          job_type: 'plan',
          status: 'queued',
          stage: 'queued',
          stage_message: 'Waiting for the storyboard planner...',
          payload: {},
          created_by: user.id,
        })
        .select('*').single();
      if (jobError) {
        await supabase.from('text_animation_projects').delete().eq('id', project.id);
        return jsonError(jobError.message, 500);
      }
      return NextResponse.json({ project, job }, { status: 201 });
    }

    if (action === 'enqueue') {
      const projectId = String(body.projectId || '');
      const jobType = String(body.jobType || '');
      if (!projectId || !['plan', 'render'].includes(jobType)) return jsonError('A valid projectId and jobType are required.');
      const { data: project, error: projectError } = await supabase
        .from('text_animation_projects').select('id,status,scenes').eq('id', projectId).maybeSingle();
      if (projectError) return jsonError(projectError.message, 500);
      if (!project) return jsonError('Text animation project not found.', 404);
      if (jobType === 'render' && !project.scenes?.length) {
        return jsonError('Generate the storyboard before rendering.');
      }

      const { data: active, error: activeError } = await supabase
        .from('text_animation_jobs').select('id,status').eq('project_id', projectId)
        .eq('job_type', jobType).in('status', ['queued', 'processing']).limit(1);
      if (activeError) return jsonError(activeError.message, 500);
      if (active?.length) return jsonError('A job of this type is already queued or processing.', 409);

      const { data: job, error: jobError } = await supabase.from('text_animation_jobs').insert({
        project_id: projectId, job_type: jobType, status: 'queued', stage: 'queued',
        stage_message: 'Waiting for a Text Animation worker...', created_by: user.id,
        payload: body.payload && typeof body.payload === 'object' ? body.payload : {},
      }).select('*').single();
      if (jobError) return jsonError(jobError.message, 500);

      await supabase.from('text_animation_projects').update({
        status: 'queued', stage: 'queued', progress: 0,
        stage_message: 'Waiting for a Text Animation worker...',
        error_message: null, updated_at: new Date().toISOString(),
      }).eq('id', projectId);
      return NextResponse.json({ job }, { status: 202 });
    }

    return jsonError('Unsupported action.');
  } catch (error) {
    console.error('[text-animations] POST failed:', error);
    return jsonError(error.message || 'Could not create the Text Animation job.', 500);
  }
}

export async function PATCH(request) {
  const { user, response } = await requireAdminApi();
  if (response) return response;

  try {
    const body = await request.json();
    const supabase = createAdminClient();
    const projectId = String(body.projectId || '');
    if (!projectId) return jsonError('projectId is required.');
    const { data: project, error: projectError } = await supabase
      .from('text_animation_projects').select('*').eq('id', projectId).maybeSingle();
    if (projectError) return jsonError(projectError.message, 500);
    if (!project) return jsonError('Text animation project not found.', 404);
    if (ACTIVE_STATUSES.has(project.status)) {
      return jsonError('The project is currently being processed. Wait for the worker to finish.', 409);
    }

    const action = body.action || 'update';
    if (action === 'update') {
      const updates = {};
      if (Array.isArray(body.scenes)) {
        const oldById = new Map((project.scenes || []).map((s) => [s.id, s]));
        updates.scenes = body.scenes.map((scene, i) => {
          const safe = scene && typeof scene === 'object' ? scene : {};
          const id = String(safe.id || `s${i + 1}`);
          const old = oldById.get(id) || {};
          const narration = String(safe.narration ?? old.narration ?? '').slice(0, 500);
          const text = String(safe.text ?? old.text ?? narration.slice(0, 60)).slice(0, 120);
          const changed = old.narration !== narration;
          return {
            ...old, ...safe, id,
            narration,
            text,
            emphasis: String(safe.emphasis ?? old.emphasis ?? '').slice(0, 40) || null,
            animationMode: ANIMATIONS.has(safe.animationMode) ? safe.animationMode : (old.animationMode || 'auto'),
            durationSeconds: changed || !old.durationSeconds
              ? Number(Math.max(2, narration.split(/\s+/).filter(Boolean).length / 2.6 + 1.1).toFixed(3))
              : old.durationSeconds,
          };
        });
      }
      if (typeof body.title === 'string' && body.title.trim()) updates.title = body.title.trim().slice(0, 180);
      if (body.preset !== undefined && PRESETS.has(body.preset)) updates.preset = body.preset;
      if (body.animation !== undefined && ANIMATIONS.has(body.animation)) updates.animation = body.animation;
      if (body.orientation !== undefined && ORIENTATIONS.has(body.orientation)) updates.orientation = body.orientation;
      if (body.voiceId !== undefined && VOICES.has(body.voiceId)) updates.voice_id = body.voiceId;
      if (body.subtitles !== undefined) updates.subtitles = Boolean(body.subtitles);
      if (!Object.keys(updates).length) return jsonError('Nothing to update.');
      updates.updated_at = new Date().toISOString();

      const { data: updated, error: updateError } = await supabase
        .from('text_animation_projects').update(updates).eq('id', projectId).select('*').single();
      if (updateError) return jsonError(updateError.message, 500);
      return NextResponse.json({ project: updated });
    }

    return jsonError('Unsupported action.');
  } catch (error) {
    console.error('[text-animations] PATCH failed:', error);
    return jsonError(error.message || 'Could not update the project.', 500);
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
    const { error } = await supabase.from('text_animation_projects').delete().eq('id', projectId);
    if (error) return jsonError(error.message, 500);
    return NextResponse.json({ deleted: true });
  } catch (error) {
    console.error('[text-animations] DELETE failed:', error);
    return jsonError(error.message || 'Could not delete the project.', 500);
  }
}
