import { requireAdminApi } from '@/lib/require-admin-api';
import { adminClient } from '@/lib/community/auth';
import { withCommunityHandler, readJson } from '@/lib/community/route';

export const dynamic = 'force-dynamic';

// Body: { name?, description?, slowModeSeconds?, isLocked?, isArchived?, position? }
export const PATCH = withCommunityHandler(async (request, { params }) => {
  const guard = await requireAdminApi();
  if (guard.response) return guard.response;
  const body = await readJson(request);
  const patch = {};
  for (const k of ['name', 'description', 'position']) if (body[k] !== undefined) patch[k] = body[k];
  if (body.slowModeSeconds !== undefined) patch.slow_mode_seconds = Math.min(Math.max(Number(body.slowModeSeconds) || 0, 0), 3600);
  if (body.isLocked !== undefined) patch.is_locked = Boolean(body.isLocked);
  if (body.isArchived !== undefined) patch.is_archived = Boolean(body.isArchived);
  if (Object.keys(patch).length === 0) return { updated: false };
  const { error } = await adminClient().from('community_channels').update(patch).eq('id', params.id);
  if (error) throw error;
  return { updated: true };
});
