import { withCommunityHandler, readJson } from '@/lib/community/route';
import { requireCommunityUser } from '@/lib/community/auth';
import { moderate } from '@/lib/community/service';
import { CommunityError } from '@/lib/community/shared';

export const dynamic = 'force-dynamic';

export const POST = withCommunityHandler(async (request) => {
  const auth = await requireCommunityUser();
  if (auth.response) return auth.response;
  const body = await readJson(request);
  await moderate.decide(auth.supabase, body.communityId, body.userId, Boolean(body.approve));
  return { ok: true };
});
