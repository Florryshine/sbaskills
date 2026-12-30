import { withCommunityHandler, readJson } from '@/lib/community/route';
import { requireCommunityUser } from '@/lib/community/auth';
import { setPollStatus } from '@/lib/community/service';

export const dynamic = 'force-dynamic';

// Staff close or reopen a poll.
export const POST = withCommunityHandler(async (request, { params }) => {
  const auth = await requireCommunityUser();
  if (auth.response) return auth.response;
  const body = await readJson(request);
  return setPollStatus(auth.supabase, params.pollId, body.status);
});
