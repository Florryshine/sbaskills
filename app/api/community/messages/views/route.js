import { withCommunityHandler, readJson } from '@/lib/community/route';
import { requireCommunityUser } from '@/lib/community/auth';
import { recordMessageViews } from '@/lib/community/service';

export const dynamic = 'force-dynamic';

// Batch "I saw these messages" for the signed-in caller only (the database
// authenticates the viewer; receipts cannot be fabricated for other users).
// Body: { messageIds: number[] } - at most 50 ids per call.
export const POST = withCommunityHandler(async (request) => {
  const auth = await requireCommunityUser();
  if (auth.response) return auth.response;
  const body = await readJson(request);
  const recorded = await recordMessageViews(auth.supabase, body.messageIds);
  return { recorded };
});
