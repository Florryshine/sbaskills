import { withCommunityHandler } from '@/lib/community/route';
import { requireCommunityUser } from '@/lib/community/auth';
import { getSession } from '@/lib/community/service';
import { mintJoinToken, ensureRoom, isLivekitConfigured, livekitConfig, liveIdentity, isRecordingConfigured } from '@/lib/community/livekit';
import { CommunityError, isCommunityStaff } from '@/lib/community/shared';

export const dynamic = 'force-dynamic';

// Mints a LiveKit join token. Listeners get canPublish=false; hosts get the mic.
export const GET = withCommunityHandler(async (request, { params }) => {
  const auth = await requireCommunityUser();
  if (auth.response) return auth.response;
  if (!isLivekitConfigured()) throw new CommunityError(503, 'live_not_configured', 'Live audio is not configured on this deployment.');

  const session = await getSession(auth.supabase, params.sessionId);
  const { data: role } = await auth.supabase.rpc('community_role', { p_community_id: session.community_id });
  if (!['admin', 'staff', 'moderator', 'member'].includes(role)) {
    throw new CommunityError(403, 'not_a_member', 'Join this community to enter the live room.');
  }
  const isHost = isCommunityStaff(auth.profile.role) || session.host_id === auth.user.id;
  if (session.status !== 'live' && !isHost) {
    throw new CommunityError(409, 'not_live', session.status === 'ended' ? 'This session has ended.' : 'This session has not started yet.');
  }

  // Fail closed: if the room cannot be created (with the session's cap), no
  // token is issued — otherwise the browser would auto-create an uncapped room.
  const room = await ensureRoom(session).catch((error) => {
    console.error('[community] ensureRoom failed:', error?.message || error);
    throw new CommunityError(503, 'live_unavailable', 'The live audio service is unavailable right now. Please try again shortly.');
  });
  const token = await mintJoinToken({ roomName: session.room_name, isHost, user: auth.user, profile: auth.profile });

  const identity = liveIdentity(auth.user.id);
  return { token, url: livekitConfig().url, identity, isHost, roomName: session.room_name, recordingAvailable: isRecordingConfigured(), room: room?.name || session.room_name };
});
