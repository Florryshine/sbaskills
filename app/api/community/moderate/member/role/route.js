import { withCommunityHandler, readJson } from '@/lib/community/route';
import { requireCommunityUser } from '@/lib/community/auth';
import { moderate } from '@/lib/community/service';
import { CommunityError } from '@/lib/community/shared';

export const dynamic = 'force-dynamic';
// Authorisation lives in the SQL function (staff + moderators only).
export const POST = withCommunityHandler(async (request) => {
  const auth = await requireCommunityUser();
  if (auth.response) return auth.response;
  const body = await readJson(request);
  if (!['member', 'moderator'].includes(body.role)) throw new CommunityError(400, 'invalid_role', 'Invalid role.');
  await moderate.setRole(auth.supabase, body.communityId, body.userId, body.role);
  return { ok: true };
});
