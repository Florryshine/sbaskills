import { withCommunityHandler } from '@/lib/community/route';
import { requireCommunityUser } from '@/lib/community/auth';
import { listChannels } from '@/lib/community/service';

export const dynamic = 'force-dynamic';

export const GET = withCommunityHandler(async (request, { params }) => {
  const auth = await requireCommunityUser();
  if (auth.response) return auth.response;
  const channels = await listChannels(auth.supabase, params.communityId);
  return new Response(JSON.stringify({ channels }), { headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
});
