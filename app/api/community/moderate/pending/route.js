import { withCommunityHandler } from '@/lib/community/route';
import { requireCommunityUser } from '@/lib/community/auth';

export const dynamic = 'force-dynamic';

// Pending join requests (the SQL function allows moderators/staff only).
export const GET = withCommunityHandler(async (request) => {
  const auth = await requireCommunityUser();
  if (auth.response) return auth.response;
  const url = new URL(request.url);
  const { data, error } = await auth.supabase.rpc('community_pending_requests', { p_community_id: url.searchParams.get('communityId') });
  if (error) throw error;
  return { pending: Array.isArray(data) ? data : [] };
});
