import { withCommunityHandler } from '@/lib/community/route';
import { requireCommunityUser } from '@/lib/community/auth';
import { live } from '@/lib/community/service';

export const dynamic = 'force-dynamic';

export const GET = withCommunityHandler(async (request, { params }) => {
  const auth = await requireCommunityUser();
  if (auth.response) return auth.response;
  const url = new URL(request.url);
  const rows = await live.attendance(auth.supabase, params.sessionId, { offset: url.searchParams.get('offset'), limit: url.searchParams.get('limit') });
  return { attendance: rows };
});
