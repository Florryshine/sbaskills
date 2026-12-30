import { withCommunityHandler, readJson } from '@/lib/community/route';
import { requireCommunityUser } from '@/lib/community/auth';
import { listMentionGroupMembers, setMentionGroupMember } from '@/lib/community/service';

export const dynamic = 'force-dynamic';

// Staff: list group members, add/approve or remove one.
export const GET = withCommunityHandler(async (_request, { params }) => {
  const auth = await requireCommunityUser();
  if (auth.response) return auth.response;
  const members = await listMentionGroupMembers(auth.supabase, params.groupId);
  return { members };
});

export const POST = withCommunityHandler(async (request, { params }) => {
  const auth = await requireCommunityUser();
  if (auth.response) return auth.response;
  const body = await readJson(request);
  await setMentionGroupMember(auth.supabase, params.groupId, body.userId, body.active !== false);
  return { ok: true };
});
