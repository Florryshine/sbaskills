// Writes community notifications into the existing student_notifications table
// (service role: students can only read/update their own rows). Only direct
// interactions create rows: replies, mentions and followed threads. Nothing is
// fanned out to every member; bulk announcements use a chunked job instead.
const BATCH = 200;

// Resolved lazily so this module (and its tests) do not need Next.js at import time.
async function adminClient() {
  const { adminClient: getClient } = await import('./auth.js');
  return getClient();
}

/**
 * Where a notification should land: the thread for a reply, the channel for a
 * top-level message. Both views highlight the message named by `?m=`.
 */
export function messageUrl(community, message, channelSlug) {
  const root = message.reply_to_id || message.id;
  if (message.reply_to_id) return `/community/${community.slug}/t/${root}?m=${message.id}`;
  return `/community/${community.slug}/c/${channelSlug || 'general'}?m=${message.id}`;
}

export async function notifyMessageTargets({ userIds, message, community, dedupeKey, admin = null, mentionUserIds = [], channelSlug }) {
  admin = admin || await adminClient();
  const targets = [...new Set((userIds || []).filter(Boolean))];
  if (targets.length === 0) return { notified: 0 };

  // Respect the dedupe key unique index on (user_id, type, metadata->>'dedupe_key').
  const { data: existing, error: existingError } = await admin
    .from('student_notifications')
    .select('user_id')
    .eq('type', 'COMMUNITY_MESSAGE')
    .eq('metadata->>dedupe_key', dedupeKey)
    .in('user_id', targets);
  if (existingError) throw existingError;
  const already = new Set((existing || []).map((r) => r.user_id));
  const mentioned = new Set(mentionUserIds || []);
  const url = messageUrl(community, message, channelSlug);

  const rows = targets
    .filter((id) => !already.has(id))
    .map((userId) => ({
      user_id: userId,
      type: 'COMMUNITY_MESSAGE',
      title: mentioned.has(userId) ? `${message.author_name} mentioned you in ${community.name}` : `${message.author_name} replied in ${community.name}`,
      body: message.content ? message.content.slice(0, 140) : 'Sent an attachment',
      action_url: url,
      metadata: { dedupe_key: dedupeKey, community_id: community.id, message_id: message.id, channel_id: message.channel_id },
    }));

  let notified = 0;
  for (let i = 0; i < rows.length; i += BATCH) {
    const batch = rows.slice(i, i + BATCH);
    const { error } = await admin.from('student_notifications').insert(batch);
    if (error) throw error;
    notified += batch.length;
  }
  return { notified };
}

/**
 * @everyone / @group mentions reach every targeted member, so they go through
 * the chunked job queue (never inline inserts). Staff-only by the database.
 */
export async function createMentionJob({ communityId, message, community, channelSlug, scope, admin = null }) {
  admin = admin || await adminClient();
  const target = scope === 'everyone' ? 'everyone' : `group:${scope.id}`;
  const payload = {
    type: 'COMMUNITY_MENTION',
    title: `${message.author_name} mentioned ${scope === 'everyone' ? 'everyone' : scope.name} in ${community.name}`,
    body: (message.content || '').replace(/\s+/g, ' ').slice(0, 140) || 'Open the message to read it.',
    action_url: messageUrl(community, message, channelSlug),
    dedupe_key: `community-mention:${message.id}:${target}`,
    notify_filter: target,
    metadata: { community_id: community.id, message_id: message.id, channel_id: message.channel_id },
  };
  const { data, error } = await admin.rpc('community_notification_job_create', {
    p_kind: 'mention', p_community_id: communityId, p_payload: payload, p_message_id: message.id, p_session_id: null,
  });
  if (error) throw error;
  return data;
}

/** Process a queued fan-out job (announcements / live reminders / mass mentions) in chunks. */
export async function processNotificationJob(jobId, batch = 500, { admin = null, maxBatches = null } = {}) {
  admin = admin || await adminClient();
  const { data, error } = await admin.rpc('community_notification_job_process', { p_job_id: jobId, p_batch: batch, p_max_batches: maxBatches });
  if (error) throw error;
  return data;
}

export async function createAnnouncementJob({ communityId, messageId, message, community, admin = null }) {
  admin = admin || await adminClient();
  const payload = {
    type: 'COMMUNITY_ANNOUNCEMENT',
    title: `New announcement in ${community.name}`,
    body: (message.content || 'Open the community to read it.').slice(0, 140),
    action_url: `/community/${community.slug}/c/${message.channel_slug || 'announcements'}?m=${message.id}`,
    dedupe_key: `community-announcement:${messageId}`,
    notify_filter: 'all_level',
    metadata: { community_id: community.id, message_id: messageId },
  };
  const { data, error } = await admin.rpc('community_notification_job_create', {
    p_kind: 'announcement', p_community_id: communityId, p_payload: payload, p_message_id: messageId, p_session_id: null,
  });
  if (error) throw error;
  return data;
}

export async function createLiveReminderJob({ communityId, sessionId, session, community, admin = null }) {
  admin = admin || await adminClient();
  const when = new Date(session.starts_at).toLocaleString('en-NG', { weekday: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Africa/Lagos' });
  const payload = {
    type: 'LIVE_SESSION',
    title: `Live session: ${session.title}`,
    body: `${when} — ${community.name}. Tap to join and listen.`,
    action_url: `/community/live/${sessionId}`,
    dedupe_key: `community-live:${sessionId}`,
    notify_filter: 'live',
    metadata: { community_id: communityId, session_id: sessionId },
  };
  const { data, error } = await admin.rpc('community_notification_job_create', {
    p_kind: 'live_reminder', p_community_id: communityId, p_payload: payload, p_message_id: null, p_session_id: sessionId,
  });
  if (error) throw error;
  return data;
}
