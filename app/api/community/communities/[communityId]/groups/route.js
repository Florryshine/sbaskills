import { withCommunityHandler, readJson } from '@/lib/community/route';
import { requireCommunityUser } from '@/lib/community/auth';
import { listMentionGroups, createMentionGroup } from '@/lib/community/service';

export const dynamic = 'force-dynamic';

// Mention groups of a community (readable by members) and staff creation.
export const GET = withCommunityHandler(async (_request, { params }) => {
  const auth = await requireCommunityUser();
  if (auth.response) return auth.response;
  const groups = await listMentionGroups(auth.supabase, params.communityId);
  return { groups };
});

export const POST = withCommunityHandler(async (request, { params }) => {
  const auth = await requireCommunityUser();
  if (auth.response) return auth.response;
  const body = await readJson(request);
  const id = await createMentionGroup(auth.supabase, params.communityId, body);
  const groups = await listMentionGroups(auth.supabase, params.communityId);
  return { id, groups };
});
