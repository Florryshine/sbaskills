import { withCommunityHandler, readJson } from '@/lib/community/route';
import { requireCommunityUser } from '@/lib/community/auth';
import { sendMessage, channelCommunityId } from '@/lib/community/service';
import { notifyMessageTargets, createMentionJob, createAnnouncementJob, processNotificationJob } from '@/lib/community/notifications';
import { communityUrlPrefix, isR2Configured } from '@/lib/community/r2';
import { CommunityError } from '@/lib/community/shared';

export const dynamic = 'force-dynamic';

export const POST = withCommunityHandler(async (request) => {
  const auth = await requireCommunityUser();
  if (auth.response) return auth.response;
  const body = await readJson(request);
  // The attachment allow-list is derived from the channel's real community,
  // resolved server-side - never from a client-supplied communityId (a member
  // of two communities must not attach the other community's files here).
  const communityId = await channelCommunityId(auth.supabase, body.channelId);
  // Fail closed: without storage configuration no legitimate upload can exist,
  // so attachments are refused rather than allowed to point anywhere.
  if (!isR2Configured() && Array.isArray(body.attachments) && body.attachments.length > 0) {
    throw new CommunityError(503, 'storage_unavailable', 'Attachments are not available on this deployment yet.');
  }
  const allowedUrlPrefix = isR2Configured() ? communityUrlPrefix(communityId) : undefined;

  const result = await sendMessage(auth.supabase, {
    channelId: body.channelId,
    content: body.content,
    attachments: body.attachments,
    replyToId: body.replyToId,
    mentionUserIds: body.mentionUserIds,
    liveSessionId: body.liveSessionId,
    mentionAll: body.mentionAll,
    mentionGroupIds: body.mentionGroupIds,
    allowedUrlPrefix,
  });

  // Notifications are best-effort: the message is already committed, so a
  // notification failure must not fail the request. Individual mentions,
  // replies and followed threads are direct writes; @everyone / @group and
  // announcements go through the chunked job queue because they can reach
  // every member.
  const notifyUserIds = result?.notify_user_ids || [];
  const massMention = result?.mention_all || result?.mention_group_ids?.length > 0;
  if (notifyUserIds.length || massMention) {
    try {
      const groupIds = result.mention_group_ids || [];
      const [{ data: community }, { data: channel }, { data: groups }] = await Promise.all([
        auth.supabase.from('communities').select('id, slug, name').eq('id', result.message.community_id).maybeSingle(),
        auth.supabase.from('community_channels').select('slug').eq('id', result.message.channel_id).maybeSingle(),
        groupIds.length ? auth.supabase.from('community_mention_groups').select('id, name').in('id', groupIds) : Promise.resolve({ data: [] }),
      ]);
      if (community) {
        const channelSlug = channel?.slug;
        if (notifyUserIds.length) {
          await notifyMessageTargets({ userIds: notifyUserIds, message: result.message, community, dedupeKey: 'community-message:' + result.message.id, mentionUserIds: result.mention_user_ids || [], channelSlug });
        }
        if (massMention) {
          const scopes = result.mention_all ? ['everyone'] : [];
          for (const groupId of groupIds) scopes.push({ id: groupId, name: groups?.find((g) => g.id === groupId)?.name || 'a group' });
          for (const scope of scopes) {
            const jobId = await createMentionJob({ communityId: community.id, message: result.message, community, channelSlug, scope });
            // Deliver right away within a small budget; anything left is finished
            // by the job runner, so large communities never slow this request down.
            if (jobId) await processNotificationJob(jobId, 500, { maxBatches: 4 });
          }
        }
      }
    } catch (error) {
      console.error('[community] notification write failed', error?.message || error);
    }
  }
  // Announcements notify every member who chose "All announcements"
  // (notify_level = 'all') through the same chunked queue.
  if (result?.message?.is_announcement) {
    try {
      const { data: community } = await auth.supabase.from('communities').select('id, slug, name').eq('id', result.message.community_id).maybeSingle();
      if (community) {
        const { data: channel } = await auth.supabase.from('community_channels').select('slug').eq('id', result.message.channel_id).maybeSingle();
        const jobId = await createAnnouncementJob({
          communityId: community.id,
          messageId: result.message.id,
          message: { ...result.message, channel_slug: channel?.slug },
          community,
        });
        if (jobId) await processNotificationJob(jobId, 500, { maxBatches: 4 });
      }
    } catch (error) {
      console.error('[community] announcement notification failed', error?.message || error);
    }
  }
  return { message: result.message, notifyUserIds };
});
