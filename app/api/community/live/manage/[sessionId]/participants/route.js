import { withCommunityHandler, readJson } from '@/lib/community/route';
import { requireCommunityStaff } from '@/lib/community/auth';
import { removeParticipant, isLivekitConfigured } from '@/lib/community/livekit';
import { live } from '@/lib/community/service';

export const dynamic = 'force-dynamic';

// Remove a disruptive listener from the room and mark them as left.
export const POST = withCommunityHandler(async (request, { params }) => {
  const auth = await requireCommunityStaff();
  if (auth.response) return auth.response;
  const body = await readJson(request);
  const { data: session } = await auth.supabase.from('community_live_sessions').select('room_name').eq('id', params.sessionId).maybeSingle();
  if (isLivekitConfigured() && session?.room_name) await removeParticipant({ room_name: session.room_name }, body.userId);
  await adminMarkLeft(params.sessionId, body.userId);
  return { ok: true };
});

async function adminMarkLeft(sessionId, userId) {
  const { adminClient } = await import('@/lib/community/auth');
  await adminClient().from('community_live_attendance').update({ left_at: new Date().toISOString() }).eq('session_id', sessionId).eq('user_id', userId);
}
