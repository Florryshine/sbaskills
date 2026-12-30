import { requireAdminApi } from '@/lib/require-admin-api';
import { adminClient } from '@/lib/community/auth';
import { withCommunityHandler } from '@/lib/community/route';

export const dynamic = 'force-dynamic';

// Recent messages across a community for moderation review
export const GET = withCommunityHandler(async (request, { params }) => {
  const guard = await requireAdminApi();
  if (guard.response) return guard.response;
  const url = new URL(request.url);
  const offset = Math.min(Math.max(0, Number(url.searchParams.get('offset')) || 0), 2000);
  const limit = Math.min(Math.max(Number(url.searchParams.get('limit')) || 50, 1), 100);
  const { data, error } = await adminClient()
    .from('community_messages')
    .select('id, channel_id, author_id, author_name, author_role, content, attachments, deleted_at, delete_reason, is_pinned, created_at')
    .eq('community_id', params.id)
    .order('id', { ascending: false })
    .range(offset, offset + limit - 1);
  if (error) throw error;
  const channelIds = [...new Set((data || []).map((m) => m.channel_id))];
  const channels = channelIds.length
    ? (await adminClient().from('community_channels').select('id, name, slug').in('id', channelIds)).data || []
    : [];
  const channelById = new Map(channels.map((c) => [c.id, c]));
  return { messages: (data || []).map((m) => ({ ...m, channel: channelById.get(m.channel_id) || null })) };
});
