import { withCommunityHandler } from '@/lib/community/route';
import { requireCommunityUser } from '@/lib/community/auth';
import { setSpeakerPermission, isLivekitConfigured } from '@/lib/community/livekit';
import { CommunityError } from '@/lib/community/shared';

export const dynamic = 'force-dynamic';

// A student whose hand was approved before they joined the media room asks for
// their mic permission to be re-applied. Only succeeds if the database says approved.
export const POST = withCommunityHandler(async (request, { params }) => {
  const auth = await requireCommunityUser();
  if (auth.response) return auth.response;
  if (!isLivekitConfigured()) throw new CommunityError(503, 'live_not_configured', 'Live audio is not configured on this deployment.');
  const { data: hand, error } = await auth.supabase
    .from('community_live_hands')
    .select('status, session_id')
    .eq('session_id', params.sessionId)
    .eq('user_id', auth.user.id)
    .maybeSingle();
  if (error) throw error;
  if (hand?.status !== 'approved') throw new CommunityError(409, 'not_approved', 'Your hand has not been approved.');
  const { data: session, error: sessionError } = await auth.supabase.from('community_live_sessions').select('room_name').eq('id', params.sessionId).maybeSingle();
  if (sessionError) throw sessionError;
  await setSpeakerPermission({ room_name: session?.room_name }, auth.user.id, true);
  return { ok: true };
});
