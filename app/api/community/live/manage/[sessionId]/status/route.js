import { withCommunityHandler, readJson } from '@/lib/community/route';
import { requireCommunityStaff } from '@/lib/community/auth';
import { live } from '@/lib/community/service';
import { ensureRoom, isLivekitConfigured } from '@/lib/community/livekit';
import { CommunityError } from '@/lib/community/shared';

export const dynamic = 'force-dynamic';

// Body: { status: 'live' | 'ended' | 'cancelled' }
export const POST = withCommunityHandler(async (request, { params }) => {
  const auth = await requireCommunityStaff();
  if (auth.response) return auth.response;
  const body = await readJson(request);
  if (!['live', 'ended', 'cancelled'].includes(body.status)) throw new CommunityError(400, 'invalid_status', 'Invalid session status.');
  if (body.status === 'live' && !isLivekitConfigured()) throw new CommunityError(503, 'live_not_configured', 'Live audio is not configured on this deployment.');
  const session = await live.setStatus(auth.supabase, params.sessionId, body.status);
  if (body.status === 'live' && isLivekitConfigured()) {
    await ensureRoom(session).catch((error) => console.error('[community] ensureRoom', error?.message || error));
  }
  return { session: { id: session.id, status: session.status, live_started_at: session.live_started_at, ended_at: session.ended_at } };
});
