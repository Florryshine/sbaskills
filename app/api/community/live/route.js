import { withCommunityHandler } from '@/lib/community/route';
import { requireCommunityUser } from '@/lib/community/auth';
import { live } from '@/lib/community/service';

export const dynamic = 'force-dynamic';

export const GET = withCommunityHandler(async (request) => {
  const auth = await requireCommunityUser();
  if (auth.response) return auth.response;
  const url = new URL(request.url);
  const sessions = await live.list(auth.supabase, url.searchParams.get('communityId'), url.searchParams.get('includeEnded') !== 'false');
  return { sessions };
});
