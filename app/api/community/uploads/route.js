import { withCommunityHandler } from '@/lib/community/route';
import { requireCommunityUser } from '@/lib/community/auth';
import { readJson } from '@/lib/community/route';
import { createCommunityUpload } from '@/lib/community/r2';
import { CommunityError } from '@/lib/community/shared';

export const dynamic = 'force-dynamic';

// Step 1 of a direct-to-R2 upload: verifies membership, then returns a
// presigned PUT the browser calls itself (no file bytes pass through Vercel).
export const POST = withCommunityHandler(async (request) => {
  const auth = await requireCommunityUser();
  if (auth.response) return auth.response;
  const body = await readJson(request);
  const { data: role, error } = await auth.supabase.rpc('community_role', { p_community_id: body.communityId });
  if (error) throw error;
  if (!['admin', 'staff', 'moderator', 'member'].includes(role)) {
    throw new CommunityError(403, 'not_a_member', 'Join this community before sharing files.');
  }
  return createCommunityUpload({ communityId: body.communityId, contentType: body.contentType, size: body.size });
});
