import { withCommunityHandler } from '@/lib/community/route';
import { requireCommunityUser } from '@/lib/community/auth';
import { unreadSummary } from '@/lib/community/service';

export const dynamic = 'force-dynamic';

// Cheap per-user summary: one indexed count per channel the user belongs to.
export const GET = withCommunityHandler(async () => {
  const auth = await requireCommunityUser();
  if (auth.response) return auth.response;
  const summary = await unreadSummary(auth.supabase);
  return { channels: Array.isArray(summary) ? summary : [] };
});
