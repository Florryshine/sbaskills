import { withCommunityHandler } from '@/lib/community/route';
import { requireCommunityUser } from '@/lib/community/auth';
import { pollStates } from '@/lib/community/service';

export const dynamic = 'force-dynamic';

// Batched per-user poll state (the client's catch-up refresh). Each caller
// receives their own my_choices / has_voted / can_manage and the results the
// poll's visibility setting allows them to see.
export const GET = withCommunityHandler(async (request) => {
  const auth = await requireCommunityUser();
  if (auth.response) return auth.response;
  const ids = new URL(request.url).searchParams.get('ids');
  const polls = await pollStates(auth.supabase, ids ? ids.split(',') : []);
  return { polls: Array.isArray(polls) ? polls : [] };
});
