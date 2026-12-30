import { withCommunityHandler, readJson } from '@/lib/community/route';
import { requireCommunityUser } from '@/lib/community/auth';
import { votePoll } from '@/lib/community/service';

export const dynamic = 'force-dynamic';

// Cast or replace the caller's ballot. One ballot per member is enforced in SQL.
export const POST = withCommunityHandler(async (request, { params }) => {
  const auth = await requireCommunityUser();
  if (auth.response) return auth.response;
  const body = await readJson(request);
  return votePoll(auth.supabase, params.pollId, body.optionIds);
});
