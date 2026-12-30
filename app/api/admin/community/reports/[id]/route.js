import { requireAdminApi } from '@/lib/require-admin-api';
import { withCommunityHandler, readJson } from '@/lib/community/route';

export const dynamic = 'force-dynamic';

// Body: { resolve: boolean, note } — uses the admin's own session so the SQL
// function's permission checks and the audit trail apply unchanged.
export const POST = withCommunityHandler(async (request, { params }) => {
  const guard = await requireAdminApi();
  if (guard.response) return guard.response;
  const body = await readJson(request);
  const { error } = await guard.supabase.rpc('community_decide_report', {
    p_report_id: params.id,
    p_resolve: Boolean(body.resolve),
    p_note: String(body.note || ''),
  });
  if (error) throw error;
  return { ok: true };
});
