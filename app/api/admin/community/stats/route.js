import { requireAdminApi } from '@/lib/require-admin-api';
import { adminClient } from '@/lib/community/auth';
import { withCommunityHandler } from '@/lib/community/route';

export const dynamic = 'force-dynamic';

// Engagement numbers for the admin overview: a handful of indexed counts.
export const GET = withCommunityHandler(async () => {
  const guard = await requireAdminApi();
  if (guard.response) return guard.response;
  const admin = adminClient();
  const since = (days) => new Date(Date.now() - days * 86400000).toISOString();
  const count = async (table, filters = []) => {
    let q = admin.from(table).select('*', { count: 'exact', head: true });
    for (const f of filters) q = q[f.op || 'eq'](f.col, f.val);
    const { count: c } = await q;
    return c || 0;
  };
  const [communities, members, moderators, messages7, messages30, openReports, liveUpcoming, liveEnded, sessionsWithRecording] = await Promise.all([
    count('communities', [{ col: 'is_archived', val: false }]),
    count('community_members', [{ col: 'status', val: 'active' }]),
    count('community_members', [{ col: 'role', val: 'moderator' }]),
    count('community_messages', [{ col: 'created_at', op: 'gte', val: since(7) }]),
    count('community_messages', [{ col: 'created_at', op: 'gte', val: since(30) }]),
    count('community_reports', [{ col: 'status', val: 'open' }]),
    count('community_live_sessions', [{ col: 'status', val: 'scheduled' }]),
    count('community_live_sessions', [{ col: 'status', val: 'ended' }]),
    count('community_live_sessions', [{ col: 'recording_status', val: 'ready' }]),
  ]);
  return { stats: { communities, members, moderators, messages7, messages30, openReports, liveUpcoming, liveEnded, sessionsWithRecording } };
});
