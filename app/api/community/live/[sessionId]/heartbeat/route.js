import { withCommunityHandler, readJson } from '@/lib/community/route';
import { requireCommunityUser } from '@/lib/community/auth';
import { live } from '@/lib/community/service';

export const dynamic = 'force-dynamic';

// Presence + listened-time. Called about once a minute while in the room.
export const POST = withCommunityHandler(async (request, { params }) => {
  const auth = await requireCommunityUser();
  if (auth.response) return auth.response;
  let body = {};
  try { body = await readJson(request); } catch { body = {}; }
  const result = await live.heartbeat(auth.supabase, params.sessionId, typeof body.identity === 'string' ? body.identity.slice(0, 64) : null);
  return result || { ok: true };
});
