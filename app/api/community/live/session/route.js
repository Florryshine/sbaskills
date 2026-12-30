import { withCommunityHandler } from '@/lib/community/route';
import { requireCommunityUser } from '@/lib/community/auth';
import { getSession } from '@/lib/community/service';

export const dynamic = 'force-dynamic';

export const GET = withCommunityHandler(async (request) => {
  const auth = await requireCommunityUser();
  if (auth.response) return auth.response;
  const url = new URL(request.url);
  const session = await getSession(auth.supabase, url.searchParams.get('sessionId'));
  const { data: role } = await auth.supabase.rpc('community_role', { p_community_id: session.community_id });
  if (!['admin', 'staff', 'moderator', 'member'].includes(role)) {
    return new Response(JSON.stringify({ error: 'Join this community to enter the live room.' }), { status: 403, headers: { 'content-type': 'application/json' } });
  }
  return { session };
});
