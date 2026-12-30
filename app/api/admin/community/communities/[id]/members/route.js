import { requireAdminApi } from '@/lib/require-admin-api';
import { adminClient } from '@/lib/community/auth';
import { withCommunityHandler } from '@/lib/community/route';

export const dynamic = 'force-dynamic';

// ?q=&status=active|pending|all&offset=&limit= — member directory for admins
export const GET = withCommunityHandler(async (request, { params }) => {
  const guard = await requireAdminApi();
  if (guard.response) return guard.response;
  const url = new URL(request.url);
  const q = (url.searchParams.get('q') || '').trim().toLowerCase();
  const status = url.searchParams.get('status') || 'active';
  const offset = Math.max(0, Number(url.searchParams.get('offset')) || 0);
  const limit = Math.min(Math.max(Number(url.searchParams.get('limit')) || 50, 1), 200);
  const admin = adminClient();

  // Search profiles first (so name/email search works), then intersect with membership.
  let profileIds = null;
  if (q) {
    const { data: matches } = await admin.from('profiles').select('id').or(`full_name.ilike.%${q}%,email.ilike.%${q}%`).limit(500);
    profileIds = (matches || []).map((p) => p.id);
    if (profileIds.length === 0) return { members: [], total: 0 };
  }

  let query = admin
    .from('community_members')
    .select('user_id, role, status, notify_level, muted_until, mute_reason, joined_at', { count: 'exact' })
    .eq('community_id', params.id)
    .order('joined_at', { ascending: false })
    .range(offset, offset + limit - 1);
  if (status !== 'all') query = query.eq('status', status);
  if (profileIds) query = query.in('user_id', profileIds);
  const { data, error, count } = await query;
  if (error) throw error;

  const ids = [...new Set((data || []).map((m) => m.user_id))];
  let profiles = [];
  if (ids.length) {
    const { data: rows } = await admin.from('profiles').select('id, full_name, email, avatar_url, role').in('id', ids);
    profiles = rows || [];
  }
  const byId = new Map(profiles.map((p) => [p.id, p]));
  return { members: (data || []).map((m) => ({ ...m, profile: byId.get(m.user_id) || null })), total: count || 0 };
});
