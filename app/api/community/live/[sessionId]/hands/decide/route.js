import { withCommunityHandler, readJson } from '@/lib/community/route';
import { requireCommunityUser } from '@/lib/community/auth';
import { live } from '@/lib/community/service';
import { setSpeakerPermission, isLivekitConfigured } from '@/lib/community/livekit';

export const dynamic = 'force-dynamic';

// Host approves/rejects a raised hand, then grants mic permission in LiveKit.
export const POST = withCommunityHandler(async (request, { params }) => {
  const auth = await requireCommunityUser();
  if (auth.response) return auth.response;
  const body = await readJson(request);
  const result = await live.decideHand(auth.supabase, params.sessionId, body.userId, Boolean(body.approve));
  let media = 'not_configured';
  if (body.approve && isLivekitConfigured()) {
    try {
      const session = await auth.supabase.from('community_live_sessions').select('room_name').eq('id', params.sessionId).maybeSingle();
      if (session.data?.room_name) {
        await setSpeakerPermission({ room_name: session.data.room_name }, body.userId, true);
        media = 'granted';
      }
    } catch (error) {
      media = 'pending';
      console.error('[community] setSpeakerPermission', error?.message || error);
    }
  }
  return { ...result, media };
});
