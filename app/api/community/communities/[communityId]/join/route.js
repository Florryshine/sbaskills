import { withCommunityHandler } from '@/lib/community/route';
import { requireCommunityUser } from '@/lib/community/auth';
import { joinCommunity } from '@/lib/community/service';

export const dynamic = 'force-dynamic';

export const POST = withCommunityHandler(async (request, { params }) => {
  const auth = await requireCommunityUser();
  if (auth.response) return auth.response;
  const status = await joinCommunity(auth.supabase, params.communityId);
  return { status };
});
