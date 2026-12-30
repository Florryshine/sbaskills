import { withCommunityHandler } from '@/lib/community/route';
import { requireCommunityUser } from '@/lib/community/auth';

export const dynamic = 'force-dynamic';

// Open reports for a community (moderator view; RLS restricts).
export const GET = withCommunityHandler(async (request) => {
  const auth = await requireCommunityUser();
  if (auth.response) return auth.response;
  const url = new URL(request.url);
  const communityId = url.searchParams.get('communityId');
  const { data, error } = await auth.supabase
    .from('community_reports')
    .select('id, message_id, reporter_id, reason, details, status, created_at')
    .eq('community_id', communityId)
    .eq('status', 'open')
    .order('created_at', { ascending: false })
    .limit(100);
  if (error) throw error;
  const reports = data || [];
  const messageIds = [...new Set(reports.map((r) => r.message_id).filter(Boolean))];
  const messages = messageIds.length
    ? await auth.supabase.from('community_messages').select('id, author_name, content, attachments, created_at, deleted_at').in('id', messageIds)
    : { data: [] };
  const byId = new Map((messages.data || []).map((m) => [m.id, m]));
  return { reports: reports.map((r) => ({ ...r, message: byId.get(r.message_id) || null })) };
});
