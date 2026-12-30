import { requireAdminApi } from '@/lib/require-admin-api';
import { adminClient } from '@/lib/community/auth';
import { withCommunityHandler } from '@/lib/community/route';

export const dynamic = 'force-dynamic';

// ?status=open|resolved|dismissed|all — moderation reports across all communities
export const GET = withCommunityHandler(async (request) => {
  const guard = await requireAdminApi();
  if (guard.response) return guard.response;
  const url = new URL(request.url);
  const status = url.searchParams.get('status') || 'open';
  let query = adminClient()
    .from('community_reports')
    .select('id, community_id, message_id, reason, details, status, resolution_note, created_at, resolved_at')
    .order('created_at', { ascending: false })
    .limit(200);
  if (status !== 'all') query = query.eq('status', status);
  const { data, error } = await query;
  if (error) throw error;
  const reports = data || [];
  const communityIds = [...new Set(reports.map((r) => r.community_id))];
  const messageIds = [...new Set(reports.map((r) => r.message_id).filter(Boolean))];
  const [communities, messages] = await Promise.all([
    communityIds.length ? adminClient().from('communities').select('id, name, slug').in('id', communityIds) : Promise.resolve({ data: [] }),
    messageIds.length ? adminClient().from('community_messages').select('id, author_name, content, attachments, created_at, deleted_at').in('id', messageIds) : Promise.resolve({ data: [] }),
  ]);
  const communityById = new Map((communities.data || []).map((c) => [c.id, c]));
  const messageById = new Map((messages.data || []).map((m) => [m.id, m]));
  return {
    reports: reports.map((r) => ({
      ...r,
      community: communityById.get(r.community_id) || null,
      message: messageById.get(r.message_id) || null,
    })),
  };
});
