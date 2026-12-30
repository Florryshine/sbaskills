import { withCommunityHandler, readJson } from '@/lib/community/route';
import { requireCommunityUser } from '@/lib/community/auth';
import { updateMentionGroup, deleteMentionGroup } from '@/lib/community/service';

export const dynamic = 'force-dynamic';

// Staff rename or delete a mention group.
export const PATCH = withCommunityHandler(async (request, { params }) => {
  const auth = await requireCommunityUser();
  if (auth.response) return auth.response;
  const body = await readJson(request);
  await updateMentionGroup(auth.supabase, params.groupId, body);
  return { ok: true };
});

export const DELETE = withCommunityHandler(async (_request, { params }) => {
  const auth = await requireCommunityUser();
  if (auth.response) return auth.response;
  await deleteMentionGroup(auth.supabase, params.groupId);
  return { ok: true };
});
