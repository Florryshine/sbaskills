import { withCommunityHandler } from '@/lib/community/route';
import { requireCommunityUser } from '@/lib/community/auth';
import { live } from '@/lib/community/service';

export const dynamic = 'force-dynamic';

// Hand queue for hosts: ?status=waiting|approved|rejected|withdrawn
export const GET = withCommunityHandler(async (request, { params }) => {
  const auth = await requireCommunityUser();
  if (auth.response) return auth.response;
  const url = new URL(request.url);
  const status = url.searchParams.get('status') || 'waiting';
  if (!['waiting', 'approved', 'rejected', 'withdrawn'].includes(status)) return { hands: [] };
  const hands = await live.hands(auth.supabase, params.sessionId, status);
  return { hands };
});
