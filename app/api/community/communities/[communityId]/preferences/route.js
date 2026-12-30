import { withCommunityHandler } from '@/lib/community/route';
import { requireCommunityUser, adminClient } from '@/lib/community/auth';
import { readJson } from '@/lib/community/route';

export const dynamic = 'force-dynamic';

// Students may only change their own notification preferences (RLS enforces it).
export const PATCH = withCommunityHandler(async (request, { params }) => {
  const auth = await requireCommunityUser();
  if (auth.response) return auth.response;
  const body = await readJson(request);
  const patch = {};
  if (body.notify_level !== undefined) {
    if (!['all', 'mentions', 'none'].includes(body.notify_level)) return { error: 'Invalid notification preference.' };
    patch.notify_level = body.notify_level;
  }
  if (body.notify_live !== undefined) patch.notify_live = Boolean(body.notify_live);
  void adminClient;
  if (Object.keys(patch).length === 0) return { updated: false };
  const { error } = await auth.supabase.from('community_members').update(patch).eq('community_id', params.communityId).eq('user_id', auth.user.id);
  if (error) throw error;
  return { updated: true };
});
