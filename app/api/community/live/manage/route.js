import { withCommunityHandler, readJson } from '@/lib/community/route';
import { requireCommunityStaff } from '@/lib/community/auth';
import { CommunityError } from '@/lib/community/shared';
import { randomUUID } from 'node:crypto';
import { createLiveReminderJob, processNotificationJob } from '@/lib/community/notifications';

export const dynamic = 'force-dynamic';

// Tutors/admins schedule a live session. Body:
// { communityId, title, description, startsAt, scheduledMinutes, listenerCap, maxSpeakers, notify }
export const POST = withCommunityHandler(async (request) => {
  const auth = await requireCommunityStaff();
  if (auth.response) return auth.response;
  const body = await readJson(request);
  const title = String(body.title || '').trim();
  if (title.length < 3 || title.length > 120) throw new CommunityError(400, 'invalid_title', 'Give the session a title (3–120 characters).');
  const startsAt = new Date(body.startsAt);
  if (Number.isNaN(startsAt.getTime())) throw new CommunityError(400, 'invalid_start', 'Choose when the session starts.');
  if (startsAt.getTime() < Date.now() - 24 * 3600 * 1000) throw new CommunityError(400, 'invalid_start', 'That start time is in the past.');
  const communityId = String(body.communityId || '');
  if (!/^[0-9a-f-]{36}$/i.test(communityId)) throw new CommunityError(400, 'invalid_id', 'Choose a community.');

  const { data: channel, error: channelError } = await auth.supabase
    .from('community_channels').select('id').eq('community_id', communityId).eq('kind', 'live').eq('is_archived', false).limit(1).maybeSingle();
  if (channelError) throw channelError;

  const session = {
    community_id: communityId,
    title,
    description: String(body.description || '').slice(0, 1000),
    host_id: auth.user.id,
    host_name: auth.profile.full_name || 'Tutor',
    chat_channel_id: channel?.id || null,
    room_name: 'sba-live-' + randomUUID(),
    starts_at: startsAt.toISOString(),
    scheduled_minutes: Math.min(Math.max(Number(body.scheduledMinutes) || 60, 5), 480),
    listener_cap: Math.min(Math.max(Number(body.listenerCap) || 200, 2), 1000),
    max_speakers: Math.min(Math.max(Number(body.maxSpeakers) || 6, 1), 20),
    status: 'scheduled',
    created_by: auth.user.id,
  };
  const { data, error } = await auth.supabase.from('community_live_sessions').insert(session).select('id, title, room_name, status, starts_at').single();
  if (error) throw error;

  if (body.notify) {
    try {
      const { data: community } = await auth.supabase.from('communities').select('id, slug, name').eq('id', communityId).maybeSingle();
      if (community) {
        const jobId = await createLiveReminderJob({ communityId, sessionId: data.id, session, community });
        await processNotificationJob(jobId);
      }
    } catch (error) {
      console.error('[community] live reminder job failed', error?.message || error);
    }
  }
  return { session: data };
});
