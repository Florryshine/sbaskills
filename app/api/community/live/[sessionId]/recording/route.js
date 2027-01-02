import { withCommunityHandler, readJson } from '@/lib/community/route';
import { requireCommunityStaff } from '@/lib/community/auth';
import { live, getSession } from '@/lib/community/service';
import { startRecording, stopRecording, isRecordingConfigured } from '@/lib/community/livekit';
import { CommunityError } from '@/lib/community/shared';

export const dynamic = 'force-dynamic';

// Host starts or stops the recording (LiveKit Egress → R2). Body: { action: 'start' | 'stop' }
export const POST = withCommunityHandler(async (request, { params }) => {
  const auth = await requireCommunityStaff();
  if (auth.response) return auth.response;
  const body = await readJson(request);
  if (!isRecordingConfigured()) throw new CommunityError(503, 'recording_not_configured', 'Recording storage is not configured on this deployment.');
  const session = await getSession(auth.supabase, params.sessionId);
  if (body.action === 'start') {
    if (session.status !== 'live') throw new CommunityError(409, 'not_live', 'Go live before recording.');
    await live.setRecording(auth.supabase, session.id, 'starting', null);
    try {
      const { egressId } = await startRecording(session);
      await live.setRecording(auth.supabase, session.id, 'recording', egressId);
    } catch (error) {
      await live.setRecording(auth.supabase, session.id, 'failed', null).catch(() => {});
      throw error;
    }
    return { recording_status: 'recording' };
  }
  // Permission gate BEFORE touching LiveKit: the SQL staff check inside
  // community_live_set_recording must run before any Egress call, otherwise a
  // plain member could stop the recording even though the status write fails.
  await live.setRecording(auth.supabase, session.id, 'processing', session.egress_id || null);
  await stopRecording(session);
  return { recording_status: 'processing' };
});
