// app/api/admin/lesson-video/route.js
// Lesson Video Engine API. POST does ONLY fast validation + insert (the
// whiteboard contract: every LLM call happens in the worker, never inside
// the 60s serverless function). GET list/?id=, PATCH retry.

import { NextResponse } from 'next/server';
import { requireAdminApi } from '@/lib/require-admin-api';
import { createSupabaseAdmin } from '@/lib/supabase-admin';

export const maxDuration = 60;

const ASPECTS = ['16:9', '9:16', '1:1'];

export async function POST(request) {
  const { response } = await requireAdminApi();
  if (response) return response;
  try {
    const body = await request.json().catch(() => ({}));
    const topic = String(body.topic || '').trim();
    if (!topic) return NextResponse.json({ error: 'A topic is required.' }, { status: 400 });
    if (topic.length > 200) return NextResponse.json({ error: 'Topic too long (max 200 chars).' }, { status: 400 });
    const durationSeconds = Number(body.durationSeconds || 120);
    if (!Number.isFinite(durationSeconds) || durationSeconds < 30 || durationSeconds > 600) {
      return NextResponse.json({ error: 'Duration must be between 30 and 600 seconds.' }, { status: 400 });
    }
    const aspect = ASPECTS.includes(body.aspect) ? body.aspect : '16:9';

    const supabase = createSupabaseAdmin();
    if (!supabase) return NextResponse.json({ error: 'Server storage is not configured.' }, { status: 500 });

    // content_assets requires a knowledge asset; resolve or create a
    // minimal one (the whiteboard route's pattern).
    let knowledgeAssetId = body.knowledgeAssetId || null;
    if (knowledgeAssetId) {
      const { data } = await supabase.from('knowledge_assets').select('id').eq('id', knowledgeAssetId).maybeSingle();
      if (!data) knowledgeAssetId = null;
    }
    if (!knowledgeAssetId) {
      const { data, error } = await supabase
        .from('knowledge_assets')
        .insert({ keyword: topic, subject: body.subject || null, source: 'lesson_video' })
        .select('id')
        .single();
      if (error) return NextResponse.json({ error: `knowledge asset: ${error.message}` }, { status: 500 });
      knowledgeAssetId = data.id;
    }

    const { data: job, error } = await supabase
      .from('lesson_video_jobs')
      .insert({
        topic,
        subject: body.subject || null,
        audience: body.audience || 'secondary school students',
        style: body.style || 'explainer',
        aspect,
        duration_seconds: Math.round(durationSeconds),
        knowledge_asset_id: knowledgeAssetId,
        status: 'queued',
        stage: 'queued',
        stage_message: 'Queued; waiting for a worker',
      })
      .select('id, status, stage, topic')
      .single();
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ jobId: job.id, status: job.status, stage: job.stage }, { status: 201 });
  } catch (e) {
    return NextResponse.json({ error: e.message || 'Unexpected error' }, { status: 500 });
  }
}

export async function GET(request) {
  const { response } = await requireAdminApi();
  if (response) return response;
  try {
    const supabase = createSupabaseAdmin();
    if (!supabase) return NextResponse.json({ error: 'Server storage is not configured.' }, { status: 500 });
    const { searchParams } = new URL(request.url);
    const id = searchParams.get('id');

    if (id) {
      const { data: job, error } = await supabase
        .from('lesson_video_jobs')
        .select('*')
        .eq('id', id)
        .maybeSingle();
      if (error || !job) return NextResponse.json({ error: 'Job not found.' }, { status: 404 });
      const { data: workers } = await supabase
        .from('lesson_video_workers')
        .select('worker_id, last_seen_at, current_job_id')
        .order('last_seen_at', { ascending: false })
        .limit(5);
      const workerOnline = (workers || []).some(
        (w) => new Date(w.last_seen_at).getTime() > Date.now() - 90 * 1000,
      );
      return NextResponse.json({ job, workers: workers || [], workerOnline, serverTime: new Date().toISOString() });
    }

    const { data: jobs, error } = await supabase
      .from('lesson_video_jobs')
      .select('id, topic, subject, status, stage, stage_message, video_url, created_at, updated_at, error_message, duration_seconds, aspect')
      .order('created_at', { ascending: false })
      .limit(20);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    const { data: workers } = await supabase
      .from('lesson_video_workers')
      .select('worker_id, last_seen_at')
      .order('last_seen_at', { ascending: false })
      .limit(5);
    const workerOnline = (workers || []).some(
      (w) => new Date(w.last_seen_at).getTime() > Date.now() - 90 * 1000,
    );
    return NextResponse.json({ jobs: jobs || [], workers: workers || [], workerOnline });
  } catch (e) {
    return NextResponse.json({ error: e.message || 'Unexpected error' }, { status: 500 });
  }
}

export async function PATCH(request) {
  const { response } = await requireAdminApi();
  if (response) return response;
  try {
    const body = await request.json().catch(() => ({}));
    const id = String(body.id || '');
    const action = String(body.action || 'retry');
    if (!id) return NextResponse.json({ error: 'Job id is required.' }, { status: 400 });
    const supabase = createSupabaseAdmin();
    if (!supabase) return NextResponse.json({ error: 'Server storage is not configured.' }, { status: 500 });
    if (action === 'retry') {
      const { error } = await supabase.rpc('retry_lesson_video_job', { p_job_id: id });
      if (error) return NextResponse.json({ error: error.message }, { status: 500 });
      return NextResponse.json({ ok: true });
    }
    return NextResponse.json({ error: `Unknown action: ${action}` }, { status: 400 });
  } catch (e) {
    return NextResponse.json({ error: e.message || 'Unexpected error' }, { status: 500 });
  }
}
