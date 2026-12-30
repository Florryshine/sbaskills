import { NextResponse } from 'next/server';
import { requireAdminApi } from '@/lib/require-admin-api';
import { adminClient } from '@/lib/community/auth';
import { jsonResponse, ok } from '@/lib/community/errors';
import { withCommunityHandler, readJson } from '@/lib/community/route';
import { CommunityError } from '@/lib/community/shared';

export const dynamic = 'force-dynamic';

export const PATCH = withCommunityHandler(async (request, { params }) => {
  const guard = await requireAdminApi();
  if (guard.response) return guard.response;
  const body = await readJson(request);
  const patch = {};
  for (const k of ['name', 'description', 'emoji', 'cover_url']) if (body[k] !== undefined) patch[k] = body[k];
  if (body.join_policy !== undefined) patch.join_policy = body.join_policy === 'approval' ? 'approval' : 'open';
  if (body.auto_join_new_students !== undefined) patch.auto_join_new_students = Boolean(body.auto_join_new_students);
  if (body.is_archived !== undefined) patch.is_archived = Boolean(body.is_archived);
  if (Object.keys(patch).length === 0) return { updated: false };
  const { error } = await adminClient().from('communities').update(patch).eq('id', params.id);
  if (error) throw error;
  return { updated: true };
});
