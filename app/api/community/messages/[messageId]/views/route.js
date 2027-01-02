import { withCommunityHandler } from '@/lib/community/route';
import { requireCommunityUser } from '@/lib/community/auth';
import { messageViewers } from '@/lib/community/service';

export const dynamic = 'force-dynamic';

// Who viewed a message (and, for announcements, which members have not yet).
// The database enforces that only tutors/administrators/moderators of the
// message's community may read this.
export const GET = withCommunityHandler(async (request, { params }) => {
  const auth = await requireCommunityUser();
  if (auth.response) return auth.response;
  const viewers = await messageViewers(auth.supabase, params.messageId);
  return { viewers };
});
