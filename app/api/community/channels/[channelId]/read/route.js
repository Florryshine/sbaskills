import { withCommunityHandler, readJson } from '@/lib/community/route';
import { requireCommunityUser } from '@/lib/community/auth';
import { markChannelRead } from '@/lib/community/service';

export const dynamic = 'force-dynamic';

export const POST = withCommunityHandler(async (request, { params }) => {
  const auth = await requireCommunityUser();
  if (auth.response) return auth.response;
  const body = await readJson(request);
  await markChannelRead(auth.supabase, params.channelId, body.messageId);
  return { ok: true };
});
