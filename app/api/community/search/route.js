import { withCommunityHandler } from '@/lib/community/route';
import { requireCommunityUser } from '@/lib/community/auth';
import { searchMessages } from '@/lib/community/service';

export const dynamic = 'force-dynamic';

export const GET = withCommunityHandler(async (request) => {
  const auth = await requireCommunityUser();
  if (auth.response) return auth.response;
  const url = new URL(request.url);
  const rows = await searchMessages(auth.supabase, url.searchParams.get('communityId'), url.searchParams.get('q'), {
    offset: url.searchParams.get('offset'),
    limit: url.searchParams.get('limit'),
  });
  return { rows, query: url.searchParams.get('q') };
});
