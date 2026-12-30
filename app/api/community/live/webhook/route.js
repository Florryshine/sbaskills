import { NextResponse } from 'next/server';
import { verifyWebhook } from '@/lib/community/livekit';
import { adminClient } from '@/lib/community/auth';
import { isLivekitConfigured } from '@/lib/community/livekit';

export const dynamic = 'force-dynamic';

// LiveKit → SBA: recording lifecycle events. Verified with the LiveKit JWT.
export async function POST(request) {
  if (!isLivekitConfigured()) return NextResponse.json({ ok: false }, { status: 503 });
  let claims;
  try {
    claims = await verifyWebhook(request.headers.get('authorization'));
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 401 });
  }
  if (!claims?.video?.roomRecord && !claims?.video?.roomAdmin && claims?.sha256 !== undefined) {
    return NextResponse.json({ error: 'Unexpected webhook issuer' }, { status: 401 });
  }
  let body;
  try { body = await request.json(); } catch { return NextResponse.json({ ok: true }); }

  const egress = body?.egress;
  if (!egress?.roomName) return NextResponse.json({ ok: true, ignored: true });
  const file = egress.fileResults?.[0];
  const update = {};
  if (body.event === 'egress_started' || body.event === 'egress_active') {
    update.recording_status = 'recording';
    update.egress_id = egress.egressId;
  } else if (body.event === 'egress_ended' || body.event === 'egress_failed') {
    const ok = egress.status === 'EGRESS_COMPLETE' || egress.status === 'EGRESS_COMPLETE_NO_RESULTS';
    update.recording_status = ok ? 'ready' : 'failed';
    update.recording_url = file?.url || file?.filename || null;
    update.recording_duration_seconds = file?.duration ? Math.round(Number(file.duration)) : null;
  } else {
    return NextResponse.json({ ok: true, ignored: true });
  }
  const { error } = await adminClient().from('community_live_sessions').update(update).eq('room_name', egress.roomName);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
