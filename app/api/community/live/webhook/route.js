import { NextResponse } from 'next/server';
import { verifyWebhookEvent, recordingPublicUrl, isLivekitConfigured } from '@/lib/community/livekit';
import { adminClient } from '@/lib/community/auth';

export const dynamic = 'force-dynamic';

// LiveKit → SBA: recording lifecycle events. Admission requires a token with
// recording/admin grants whose sha256 claim matches the raw body, so ordinary
// join tokens (signed with the same secret) can never post here.
export async function POST(request) {
  if (!isLivekitConfigured()) return NextResponse.json({ ok: false }, { status: 503 });
  const raw = await request.text();
  let claims;
  try {
    claims = await verifyWebhookEvent(raw, request.headers.get('authorization'));
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 401 });
  }
  let body;
  try { body = JSON.parse(raw); } catch { return NextResponse.json({ ok: true }); }

  const egress = body?.egress;
  if (!egress?.roomName) return NextResponse.json({ ok: true, ignored: true });
  const file = egress.fileResults?.[0] || egress.file?.results?.[0];
  const update = {};
  if (body.event === 'egress_started' || body.event === 'egress_active') {
    update.recording_status = 'recording';
    update.egress_id = egress.egressId;
  } else if (body.event === 'egress_ended' || body.event === 'egress_failed') {
    const ok = egress.status === 'EGRESS_COMPLETE' || egress.status === 'EGRESS_COMPLETE_NO_RESULTS';
    update.recording_status = ok ? 'ready' : 'failed';
    // Egress may report only the storage key; make the stored URL always public.
    update.recording_url = file?.url || recordingPublicUrl(file?.filename) || null;
    update.recording_duration_seconds = file?.duration ? Math.round(Number(file.duration)) : null;
  } else {
    return NextResponse.json({ ok: true, ignored: true });
  }
  const { error } = await adminClient().from('community_live_sessions').update(update).eq('room_name', egress.roomName);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
