// app/api/admin/character-animation/route.js
// Camera-Directed Character Animation Engine — job CRUD.
//   POST { title?, script?, project?, orientation?, resolution? }
//     script  -> plain-text directing script, parsed server-side into project
//                JSON by lib/character-engine/parse.js (no LLM, no cost).
//     project -> validated project JSON straight from the visual editor.
//   GET ?id=<jobId> -> one job; GET (no id) -> 20 most recent.
//   PATCH { id, action: 'retry' } -> re-queue a failed job.
//
// Rendering happens on the existing local-video-renderer worker fleet
// (character-worker.js) via Supabase-backed claiming — same contract as the
// stickman and whiteboard engines. Free toolchain only: Remotion + edge-tts.

import { NextResponse } from 'next/server';
import { requireAdminApi } from '@/lib/require-admin-api';
import { createAdminClient } from '@/lib/supabase-admin';
import { validateProject, projectDuration } from '../../../../lib/character-engine/schema';
import { parseScript } from '../../../../lib/character-engine/parse';

export const maxDuration = 60;

export async function GET(req) {
  const { response } = await requireAdminApi();
  if (response) return response;
  const { searchParams } = new URL(req.url);
  const id = searchParams.get('id');
  const supabase = createAdminClient();

  if (!id) {
    const { data, error } = await supabase
      .from('character_animation_jobs')
      .select('id, title, status, stage, stage_message, video_url, duration_seconds, orientation, resolution, error_message, created_at')
      .order('created_at', { ascending: false })
      .limit(20);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ jobs: data });
  }

  const { data: job, error } = await supabase
    .from('character_animation_jobs')
    .select('*')
    .eq('id', id)
    .single();
  if (error || !job) return NextResponse.json({ error: 'Job not found' }, { status: 404 });
  return NextResponse.json({ job });
}

export async function POST(req) {
  const { user, response } = await requireAdminApi();
  if (response) return response;
  let body;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const supabase = createAdminClient();
  let project = null;
  let unparsed = [];
  let parseWarnings = [];

  try {
    if (body.project) {
      const result = validateProject(body.project);
      if (!result.ok) return NextResponse.json({ error: 'Project validation failed', details: result.errors }, { status: 400 });
      project = result.project;
    } else if (body.script && String(body.script).trim()) {
      const parsed = parseScript(String(body.script), { title: body.title, environment: body.environment });
      project = parsed.project;
      unparsed = parsed.unparsed;
      parseWarnings = parsed.validationErrors;
    } else {
      return NextResponse.json({ error: 'Provide either a project JSON or a script.' }, { status: 400 });
    }
  } catch (err) {
    return NextResponse.json({ error: `Could not build project: ${err.message}` }, { status: 400 });
  }

  const { data, error } = await supabase
    .from('character_animation_jobs')
    .insert({
      title: String(body.title || project.title || 'Untitled animation').slice(0, 200),
      status: 'queued',
      stage: 'queued',
      stage_message: 'Queued for the character animation worker',
      script_text: body.script ? String(body.script).slice(0, 50000) : null,
      project,
      duration_seconds: projectDuration(project),
      orientation: project.orientation,
      resolution: project.resolution,
      created_by: user?.id || null,
    })
    .select('id')
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ id: data.id, project, unparsed, parseWarnings });
}

export async function PATCH(req) {
  const { response } = await requireAdminApi();
  if (response) return response;
  let body;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }
  if (!body?.id || body.action !== 'retry') {
    return NextResponse.json({ error: 'Provide { id, action: "retry" }.' }, { status: 400 });
  }
  const supabase = createAdminClient();
  const { error } = await supabase
    .from('character_animation_jobs')
    .update({
      status: 'queued',
      stage: 'queued',
      stage_message: 'Re-queued by admin',
      error_message: null,
      attempt_count: 0,
      claim_token: null,
      worker_id: null,
      claimed_at: null,
      heartbeat_at: null,
      updated_at: new Date().toISOString(),
    })
    .eq('id', body.id)
    .eq('status', 'failed');
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ success: true });
}

export async function DELETE(req) {
  const { response } = await requireAdminApi();
  if (response) return response;
  const { searchParams } = new URL(req.url);
  const id = searchParams.get('id');
  if (!id) return NextResponse.json({ error: 'Provide ?id.' }, { status: 400 });
  const supabase = createAdminClient();
  const { error } = await supabase.from('character_animation_jobs').delete().eq('id', id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ success: true });
}
