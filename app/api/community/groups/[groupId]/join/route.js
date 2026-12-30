import { withCommunityHandler } from '@/lib/community/route';
import { requireCommunityUser } from '@/lib/community/auth';
import { joinMentionGroup } from '@/lib/community/service';

export const dynamic = 'force-dynamic';

// Members join a group themselves (approval groups create a pending request).
export const POST = withCommunityHandler(async (_request, { params }) => {
  const auth = await requireCommunityUser();
  if (auth.response) return auth.response;
  const status = await joinMentionGroup(auth.supabase, params.groupId);
  return { ok: true, status: status ?? null };
});
