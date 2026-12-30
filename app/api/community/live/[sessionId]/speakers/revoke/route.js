import { withCommunityHandler, readJson } from '@/lib/community/route';
import { requireCommunityUser } from '@/lib/community/auth';
import { live } from '@/lib/community/service';
import { setSpeakerPermission, isLivekitConfigured } from '@/lib/community/livekit';

export const dynamic = 'force-dynamic';

export const POST = withCommunityHandler(async (request, { params }) => {
  const auth = await requireCommunityUser();
  if (auth.response) return auth.response;
  const body = await readJson(request);
  await live.revokeSpeaker(auth.supabase, params.sessionId, body.userId);
  if (isLivekitConfigured()) {
    const session = await auth.supabase.from('community_live_sessions').select('room_name').eq('id', params.sessionId).maybeSingle();
    if (session.data?.room_name) await setSpeakerPermission({ room_name: session.data.room_name }, body.userId, false).catch((error) => console.error('[community] revoke', error?.message || error));
  }
  return { ok: true };
});
