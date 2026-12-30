import { withCommunityHandler } from '@/lib/community/route';
import { requireCommunityUser } from '@/lib/community/auth';
import { memberSearch } from '@/lib/community/service';

export const dynamic = 'force-dynamic';

export const GET = withCommunityHandler(async (request) => {
  const auth = await requireCommunityUser();
  if (auth.response) return auth.response;
  const url = new URL(request.url);
  const members = await memberSearch(auth.supabase, url.searchParams.get('communityId'), url.searchParams.get('q'), {
    offset: url.searchParams.get('offset'),
    limit: url.searchParams.get('limit'),
  });
  return { members };
});
