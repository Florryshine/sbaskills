import { requireAdminApi } from '@/lib/require-admin-api';
import { adminClient } from '@/lib/community/auth';
import { withCommunityHandler, readJson } from '@/lib/community/route';
import { CommunityError } from '@/lib/community/shared';

export const dynamic = 'force-dynamic';

const DEFAULT_CHANNELS = [
  ['announcements', 'Announcements', 'announcements', 0],
  ['general', 'General', 'text', 1],
  ['questions', 'Questions', 'text', 2],
  ['materials', 'Materials', 'text', 3],
  ['live', 'Live Sessions', 'live', 4],
];

export const GET = withCommunityHandler(async () => {
  const guard = await requireAdminApi();
  if (guard.response) return guard.response;
  const admin = adminClient();
  const { data, error } = await admin.from('communities').select('*').order('created_at', { ascending: true });
  if (error) throw error;
  const communities = [];
  for (const c of data || []) {
    const { count } = await admin.from('community_members').select('user_id', { count: 'exact', head: true }).eq('community_id', c.id).eq('status', 'active');
    const { count: pending } = await admin.from('community_members').select('user_id', { count: 'exact', head: true }).eq('community_id', c.id).eq('status', 'pending');
    communities.push({ ...c, member_count: count || 0, pending_count: pending || 0 });
  }
  return { communities };
});

// Body: { name, description, emoji, kind, joinPolicy, autoJoinNewStudents }
export const POST = withCommunityHandler(async (request) => {
  const guard = await requireAdminApi();
  if (guard.response) return guard.response;
  const body = await readJson(request);
  const name = String(body.name || '').trim().slice(0, 80);
  const slug = String(body.slug || name).toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  if (name.length < 2) throw new CommunityError(400, 'invalid_name', 'Give the community a name.');
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug) || slug.length < 2) throw new CommunityError(400, 'invalid_slug', 'Use letters and numbers for the community link.');
  const admin = adminClient();
  const { data: existing } = await admin.from('communities').select('id').eq('slug', slug).maybeSingle();
  if (existing) throw new CommunityError(409, 'slug_taken', 'A community with that link already exists.');
  const { data, error } = await admin.from('communities').insert({
    slug,
    name,
    description: String(body.description || '').slice(0, 500),
    emoji: String(body.emoji || '📚').slice(0, 8),
    kind: ['general', 'subject', 'course', 'cohort'].includes(body.kind) ? body.kind : 'subject',
    join_policy: body.joinPolicy === 'approval' ? 'approval' : 'open',
    auto_join_new_students: Boolean(body.autoJoinNewStudents),
  }).select().single();
  if (error) throw error;
  for (const [chSlug, chName, kind, position] of DEFAULT_CHANNELS) {
    const { error: channelError } = await admin.from('community_channels').insert({
      community_id: data.id, slug: chSlug, name: chName, kind, position, description: '',
    });
    if (channelError) console.error('[community] default channel create failed', channelError.message);
  }
  return { community: data };
});
