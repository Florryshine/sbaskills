import { withCommunityHandler } from '@/lib/community/route';
import { requireCommunityUser } from '@/lib/community/auth';
import { listMessages } from '@/lib/community/service';

export const dynamic = 'force-dynamic';

export const GET = withCommunityHandler(async (request, { params }) => {
  const auth = await requireCommunityUser();
  if (auth.response) return auth.response;
  const url = new URL(request.url);
  const result = await listMessages(auth.supabase, params.channelId, {
    before: url.searchParams.get('before'),
    after: url.searchParams.get('after'),
    limit: url.searchParams.get('limit'),
  });
  return new Response(JSON.stringify(result), { headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
});
