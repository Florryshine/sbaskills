import { withCommunityHandler } from '@/lib/community/route';
import { requireCommunityUser } from '@/lib/community/auth';
import { listCommunities } from '@/lib/community/service';

export const dynamic = 'force-dynamic';

export const GET = withCommunityHandler(async () => {
  const auth = await requireCommunityUser();
  if (auth.response) return auth.response;
  const communities = await listCommunities(auth.supabase, auth.user.id);
  return new Response(JSON.stringify({ communities }), { headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
});
