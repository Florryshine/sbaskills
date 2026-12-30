import { withCommunityHandler, readJson } from '@/lib/community/route';
import { requireCommunityUser } from '@/lib/community/auth';
import { moderate } from '@/lib/community/service';
import { CommunityError } from '@/lib/community/shared';

export const dynamic = 'force-dynamic';

// Body: { communityId, userId, minutes, reason }
export const POST = withCommunityHandler(async (request) => {
  const auth = await requireCommunityUser();
  if (auth.response) return auth.response;
  const body = await readJson(request);
  await moderate.mute(auth.supabase, body.communityId, body.userId, body.minutes, body.reason);
  return { ok: true };
});
