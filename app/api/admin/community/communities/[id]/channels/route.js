import { NextResponse } from 'next/server';
import { requireAdminApi } from '@/lib/require-admin-api';
import { adminClient } from '@/lib/community/auth';
import { jsonResponse, ok } from '@/lib/community/errors';
import { withCommunityHandler, readJson } from '@/lib/community/route';
import { CommunityError } from '@/lib/community/shared';

export const dynamic = 'force-dynamic';

// Body: { slug, name, description, kind, position, slowModeSeconds }
export const POST = withCommunityHandler(async (request, { params }) => {
  const guard = await requireAdminApi();
  if (guard.response) return guard.response;
  const body = await readJson(request);
  const slug = String(body.slug || body.name || '').toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) throw new CommunityError(400, 'invalid_slug', 'Channel link must use letters and numbers.');
  const { data, error } = await adminClient().from('community_channels').insert({
    community_id: params.id, slug, name: String(body.name || slug).slice(0, 60), description: String(body.description || '').slice(0, 300),
    kind: ['text', 'announcements', 'live'].includes(body.kind) ? body.kind : 'text',
    position: Number(body.position) || 10, slow_mode_seconds: Math.min(Math.max(Number(body.slowModeSeconds) || 0, 0), 3600),
  }).select().single();
  if (error) throw error;
  return { channel: data };
});
