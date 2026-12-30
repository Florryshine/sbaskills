import { withCommunityHandler } from '@/lib/community/route';
import { requireCommunityUser } from '@/lib/community/auth';

export const dynamic = 'force-dynamic';

// The caller's own hand state (own rows are readable via RLS).
export const GET = withCommunityHandler(async (request, { params }) => {
  const auth = await requireCommunityUser();
  if (auth.response) return auth.response;
  const { data, error } = await auth.supabase
    .from('community_live_hands')
    .select('status')
    .eq('session_id', params.sessionId)
    .eq('user_id', auth.user.id)
    .maybeSingle();
  if (error) throw error;
  return { status: data?.status || 'none' };
});
