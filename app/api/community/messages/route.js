import { withCommunityHandler, readJson } from '@/lib/community/route';
import { requireCommunityUser } from '@/lib/community/auth';
import { sendMessage } from '@/lib/community/service';
import { notifyMessageTargets, createMentionJob, processNotificationJob } from '@/lib/community/notifications';
import { communityUrlPrefix, isR2Configured } from '@/lib/community/r2';

export const dynamic = 'force-dynamic';

export const POST = withCommunityHandler(async (request) => {
  const auth = await requireCommunityUser();
  if (auth.response) return auth.response;
  const body = await readJson(request);
  const allowedUrlPrefix = isR2Configured() ? communityUrlPrefix(body.communityId) : undefined;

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
  // replies and followed threads are direct writes; @everyone / @group go
  // through the chunked job queue because they can reach every member.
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
  return { message: result.message, notifyUserIds };
});
