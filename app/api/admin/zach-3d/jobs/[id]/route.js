import { NextResponse } from 'next/server';
import { requireAdminApi } from '@/lib/require-admin-api';
import { createAdminClient } from '@/lib/supabase-admin';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function PATCH(request, { params }) {
  const { response } = await requireAdminApi();
  if (response) return response;
  const id = params?.id;
  if (!id) return NextResponse.json({ error: 'Job ID is required.' }, { status: 400 });
  const body = await request.json().catch(() => ({}));
  const action = body.action;
  const supabase = createAdminClient();
  if (action === 'retry') {
    const { data, error } = await supabase.from('zach_3d_jobs')
      .update({ status: 'queued', stage: 'queued', progress: 0, stage_message: 'Queued for retry.', error_details: null, attempt_count: 0, claim_token: null, worker_id: null, claimed_at: null, heartbeat_at: null, cancel_requested: false, completed_at: null, updated_at: new Date().toISOString() })
      .eq('id', id).eq('status', 'failed')
      .select('id,status,stage,progress,stage_message').maybeSingle();
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    if (!data) return NextResponse.json({ error: 'Only failed jobs can be retried.' }, { status: 409 });
    return NextResponse.json({ job: data });
  }
  if (action === 'cancel') {
    const { data, error } = await supabase.from('zach_3d_jobs')
      .update({ status: 'cancelled', cancel_requested: true, stage: 'cancelled', stage_message: 'Cancellation requested by administrator.', claim_token: null, updated_at: new Date().toISOString() })
      .eq('id', id).in('status', ['queued', 'processing'])
      .select('id,status,stage').maybeSingle();
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    if (!data) return NextResponse.json({ error: 'Job is no longer cancellable.' }, { status: 409 });
    return NextResponse.json({ job: data });
  }
  return NextResponse.json({ error: 'Action must be retry or cancel.' }, { status: 400 });
}
