import { withCommunityHandler } from '@/lib/community/route';
import { requireCommunityUser } from '@/lib/community/auth';
import { threadMessages } from '@/lib/community/service';

export const dynamic = 'force-dynamic';

export const GET = withCommunityHandler(async (request, { params }) => {
  const auth = await requireCommunityUser();
  if (auth.response) return auth.response;
  const url = new URL(request.url);
  const result = await threadMessages(auth.supabase, params.messageId, { before: url.searchParams.get('before'), limit: url.searchParams.get('limit') });
  return new Response(JSON.stringify(result), { headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
});
