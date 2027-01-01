// Server-side community service. Every function takes the Supabase client as
// its first argument so route handlers stay thin and tests can pass a fake.
// All authorization is enforced by Postgres (RLS + SQL function checks); this
// layer adds validation, normalisation and error mapping.
import {
  CommunityError,
  normalizeContent,
  validateAttachments,
  validateMentionIds,
  validateMessageId,
  validateUuid,
  validateEmoji,
  clampPageSize,
  validateSearchQuery,
  COMMUNITY_LIMITS,
  validateMentionGroups,
  validatePollInput,
  validatePollVote,
  validateGroupInput,
} from './shared.js';

async function rpc(db, name, args) {
  const { data, error } = await db.rpc(name, args);
  if (error) throw error;
  return data;
}

async function one(db, name, args) {
  const data = await rpc(db, name, args);
  return Array.isArray(data) ? data[0] ?? null : data;
}

// ---------------------------------------------------------------------------
// Communities & membership
// ---------------------------------------------------------------------------

export async function listCommunities(db, userId) {
  const { data: communities, error } = await db
    .from('communities')
    .select('id, slug, name, description, emoji, cover_url, kind, join_policy')
    .eq('is_archived', false)
    .order('kind', { ascending: true })
    .order('name', { ascending: true });
  if (error) throw error;
  // Own memberships are readable only for the caller (RLS). user_id and
  // muted_until are needed by the UI (own-message detection in threads, the
  // muted composer state).
  const { data: memberships, error: memberError } = await db
    .from('community_members')
    .select('community_id, user_id, role, status, notify_level, notify_live, muted_until')
    .eq('user_id', userId);
  if (memberError) throw memberError;
  const byCommunity = new Map((memberships || []).map((m) => [m.community_id, m]));
  return (communities || []).map((c) => ({ ...c, membership: byCommunity.get(c.id) || null }));
}

export async function listChannels(db, communityId) {
  const { data, error } = await db
    .from('community_channels')
    .select('id, slug, name, description, kind, position, slow_mode_seconds, is_locked, last_message_at, last_message_id')
    .eq('community_id', communityId)
    .eq('is_archived', false)
    .order('position', { ascending: true });
  if (error) throw error;
  return data || [];
}

export async function communityBySlug(db, slug) {
  const { data, error } = await db
    .from('communities')
    .select('id, slug, name, description, emoji, cover_url, kind, join_policy')
    .eq('slug', slug)
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new CommunityError(404, 'not_found', 'Community not found.');
  return data;
}

export async function channelBySlug(db, communityId, channelSlug) {
  const { data, error } = await db
    .from('community_channels')
    .select('id, slug, name, description, kind, position, slow_mode_seconds, is_locked')
    .eq('community_id', communityId)
    .eq('slug', channelSlug)
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new CommunityError(404, 'not_found', 'Channel not found.');
  return data;
}

export const joinCommunity = (db, communityId) => rpc(db, 'community_join', { p_community_id: validateUuid(communityId, 'Community') });
export const leaveCommunity = (db, communityId) => rpc(db, 'community_leave', { p_community_id: validateUuid(communityId, 'Community') });

export async function setMembershipPreferences(db, communityId, { notify_level, notify_live }) {
  const patch = {};
  if (notify_level !== undefined) {
    if (!['all', 'mentions', 'none'].includes(notify_level)) throw new CommunityError(400, 'invalid_notify_level', 'Invalid notification preference.');
    patch.notify_level = notify_level;
  }
  if (notify_live !== undefined) patch.notify_live = Boolean(notify_live);
  if (Object.keys(patch).length === 0) return { updated: false };
  const { error } = await db.from('community_members').update(patch).eq('community_id', communityId).eq('user_id', (await db.auth.getUser()).data.user?.id);
  if (error) throw error;
  return { updated: true };
}

export const unreadSummary = (db) => rpc(db, 'community_unread_summary', {});

// ---------------------------------------------------------------------------
// Messaging
// ---------------------------------------------------------------------------

// Attachments are passed as a real JSON array: PostgREST binds named RPC
// arguments as-is, so a pre-stringified value would arrive at the jsonb
// parameter as a string scalar and every send/edit would fail the
// `jsonb_typeof(...) <> 'array'` check inside the SQL function.
export async function sendMessage(db, { channelId, content, attachments, replyToId, mentionUserIds, liveSessionId, allowedUrlPrefix, mentionAll, mentionGroupIds }) {
  const args = {
    p_channel_id: validateUuid(channelId, 'Channel'),
    p_content: normalizeContent(content),
    p_attachments: validateAttachments(attachments, { allowedUrlPrefix }),
    p_reply_to_id: replyToId == null ? null : validateMessageId(replyToId, 'Reply target'),
    p_mention_user_ids: validateMentionIds(mentionUserIds),
    p_live_session_id: liveSessionId == null ? null : validateUuid(liveSessionId, 'Live session'),
    p_mention_all: Boolean(mentionAll),
    p_mention_group_ids: validateMentionGroups(mentionGroupIds),
  };
  if (args.p_content.length > COMMUNITY_LIMITS.messageMaxLength) {
    throw new CommunityError(400, 'message_too_long', `Messages are limited to ${COMMUNITY_LIMITS.messageMaxLength} characters.`);
  }
  return rpc(db, 'community_send_message', args);
}

export async function editMessage(db, messageId, { content, attachments, allowedUrlPrefix }) {
  return rpc(db, 'community_edit_message', {
    p_message_id: validateMessageId(messageId),
    p_content: normalizeContent(content),
    p_attachments: validateAttachments(attachments, { allowedUrlPrefix }),
  });
}

export const deleteMessage = (db, messageId, reason = '') =>
  rpc(db, 'community_delete_message', { p_message_id: validateMessageId(messageId), p_reason: String(reason || '').slice(0, 300) });

export const setReaction = (db, messageId, emoji, active) =>
  rpc(db, 'community_set_reaction', { p_message_id: validateMessageId(messageId), p_emoji: validateEmoji(emoji), p_active: Boolean(active) });

export const setPin = (db, messageId, pinned) =>
  rpc(db, 'community_set_pin', { p_message_id: validateMessageId(messageId), p_pinned: Boolean(pinned) });

export const setFollow = (db, messageId, following) =>
  rpc(db, 'community_set_follow', { p_message_id: validateMessageId(messageId), p_following: Boolean(following) });

export const reportMessage = (db, messageId, reason, details) => {
  const allowed = ['spam', 'abuse', 'harassment', 'cheating', 'off_topic', 'other'];
  if (!allowed.includes(reason)) throw new CommunityError(400, 'invalid_reason', 'Choose a reason for the report.');
  return rpc(db, 'community_report_message', {
    p_message_id: validateMessageId(messageId),
    p_reason: reason,
    p_details: String(details || '').slice(0, 1000),
  });
};

export async function listMessages(db, channelId, { before, after, limit } = {}) {
  const data = await rpc(db, 'community_messages_list', {
    p_channel_id: validateUuid(channelId, 'Channel'),
    p_before_id: before == null || before === '' ? null : validateMessageId(before, 'Cursor'),
    p_after_id: after == null || after === '' ? null : validateMessageId(after, 'Cursor'),
    p_limit: clampPageSize(limit),
  });
  const rows = Array.isArray(data) ? data : [];
  return { rows, hasMore: rows.length >= clampPageSize(limit) };
}

export async function threadMessages(db, messageId, { before, limit } = {}) {
  const data = await rpc(db, 'community_messages_thread', {
    p_message_id: validateMessageId(messageId),
    p_before_id: before == null || before === '' ? null : validateMessageId(before, 'Cursor'),
    p_limit: clampPageSize(limit),
  });
  const rows = Array.isArray(data) ? data : [];
  return { rows, parent: rows.find((r) => r.id === Number(messageId)) || null, hasMore: rows.length >= clampPageSize(limit) };
}

export const pinnedMessages = async (db, channelId) => {
  const data = await rpc(db, 'community_pinned_messages', { p_channel_id: validateUuid(channelId, 'Channel') });
  return Array.isArray(data) ? data : [];
};

export async function searchMessages(db, communityId, query, { offset, limit } = {}) {
  const data = await rpc(db, 'community_search', {
    p_community_id: validateUuid(communityId, 'Community'),
    p_query: validateSearchQuery(query),
    p_offset: Math.min(Math.max(Number(offset) || 0, 0), COMMUNITY_LIMITS.searchOffsetMax),
    p_limit: clampPageSize(limit, 30),
  });
  return Array.isArray(data) ? data : [];
}

export const markChannelRead = (db, channelId, messageId) =>
  rpc(db, 'community_channel_mark_read', { p_channel_id: validateUuid(channelId, 'Channel'), p_message_id: Number(messageId) || 0 });

/** The community a channel belongs to (server-side, never from the client body). */
export async function channelCommunityId(db, channelId) {
  const { data, error } = await db
    .from('community_channels')
    .select('community_id')
    .eq('id', validateUuid(channelId, 'Channel'))
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new CommunityError(404, 'not_found', 'Channel not found.');
  return data.community_id;
}

// ---------------------------------------------------------------------------
// Message read receipts (who viewed a message; moderators only)
// ---------------------------------------------------------------------------
/** Record the caller's first view of up to 50 messages. Returns how many rows were inserted. */
export const recordMessageViews = (db, messageIds) => {
  const ids = (Array.isArray(messageIds) ? messageIds : [])
    .map((id) => Number(id))
    .filter((id) => Number.isInteger(id) && id > 0)
    .slice(0, 50);
  if (ids.length === 0) return Promise.resolve(0);
  return rpc(db, 'community_message_record_views', { p_message_ids: ids });
};

/** Who viewed a message (staff/moderators only; SQL enforces permissions). */
export const messageViewers = (db, messageId) =>
  one(db, 'community_message_viewers', { p_message_id: validateMessageId(messageId, 'Message') });

export async function memberSearch(db, communityId, query, { offset = 0, limit = 20 } = {}) {
  const data = await rpc(db, 'community_member_search', {
    p_community_id: validateUuid(communityId, 'Community'),
    p_query: String(query || '').slice(0, 50),
    p_offset: Math.min(Math.max(Number(offset) || 0, 0), 5000),
    p_limit: Math.min(Math.max(Number(limit) || 20, 1), 50),
  });
  return Array.isArray(data) ? data : [];
}

// ---------------------------------------------------------------------------
// Moderation (staff + community moderators)
// ---------------------------------------------------------------------------

export const moderate = {
  setRole: (db, communityId, userId, role) => rpc(db, 'community_member_set_role', { p_community_id: communityId, p_user_id: userId, p_role: role }),
  decide: (db, communityId, userId, approve) => rpc(db, 'community_member_decide', { p_community_id: communityId, p_user_id: userId, p_approve: Boolean(approve) }),
  mute: (db, communityId, userId, minutes, reason) => rpc(db, 'community_mute_member', { p_community_id: communityId, p_user_id: userId, p_minutes: Number(minutes), p_reason: String(reason || '') }),
  unmute: (db, communityId, userId) => rpc(db, 'community_unmute_member', { p_community_id: communityId, p_user_id: userId }),
  ban: (db, communityId, userId, reason, days) => rpc(db, 'community_ban_member', { p_community_id: communityId, p_user_id: userId, p_reason: String(reason || ''), p_days: days == null ? null : Number(days) }),
  unban: (db, communityId, userId) => rpc(db, 'community_unban_member', { p_community_id: communityId, p_user_id: userId }),
  decideReport: (db, reportId, resolve, note) => rpc(db, 'community_decide_report', { p_report_id: reportId, p_resolve: Boolean(resolve), p_note: String(note || '') }),
  setChannelLock: (db, channelId, locked) => rpc(db, 'community_set_channel_lock', { p_channel_id: channelId, p_locked: Boolean(locked) }),
  purgeMessage: (db, messageId, reason) => rpc(db, 'community_purge_message', { p_message_id: messageId, p_reason: String(reason || '') }),
};

// ---------------------------------------------------------------------------
// Live sessions
// ---------------------------------------------------------------------------

export const live = {
  list: async (db, communityId, includeEnded = true) => {
    const data = await rpc(db, 'community_live_list', { p_community_id: communityId, p_include_ended: includeEnded });
    return Array.isArray(data) ? data : [];
  },
  heartbeat: (db, sessionId, identity = null) => one(db, 'community_live_heartbeat', { p_session_id: sessionId, p_identity: identity }),
  leave: (db, sessionId) => rpc(db, 'community_live_leave', { p_session_id: sessionId }),
  raiseHand: (db, sessionId, raised) => rpc(db, 'community_live_raise_hand', { p_session_id: sessionId, p_raised: Boolean(raised) }),
  decideHand: (db, sessionId, userId, approve) => rpc(db, 'community_live_decide_hand', { p_session_id: sessionId, p_user_id: userId, p_approve: Boolean(approve) }),
  revokeSpeaker: (db, sessionId, userId) => rpc(db, 'community_live_revoke_speaker', { p_session_id: sessionId, p_user_id: userId }),
  hands: async (db, sessionId, status = 'waiting') => {
    const data = await rpc(db, 'community_live_hands_list', { p_session_id: sessionId, p_status: status });
    return Array.isArray(data) ? data : [];
  },
  setStatus: (db, sessionId, status) => one(db, 'community_live_set_status', { p_session_id: sessionId, p_status: status }),
  setRecording: (db, sessionId, status, egressId) => rpc(db, 'community_live_set_recording', { p_session_id: sessionId, p_status: status, p_egress_id: egressId || null }),
  attendance: async (db, sessionId, { offset = 0, limit = 100 } = {}) => {
    const data = await rpc(db, 'community_live_attendance_list', { p_session_id: sessionId, p_offset: offset, p_limit: limit });
    return Array.isArray(data) ? data : [];
  },
};

export async function getSession(db, sessionId) {
  const { data, error } = await db
    .from('community_live_sessions')
    .select('id, community_id, title, description, host_id, host_name, chat_channel_id, room_name, starts_at, scheduled_minutes, status, listener_cap, max_speakers, recording_status, recording_url, recording_duration_seconds, total_attendees, peak_listeners, live_started_at, ended_at')
    .eq('id', validateUuid(sessionId, 'Live session'))
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new CommunityError(404, 'not_found', 'Live session not found.');
  return data;
}

// ---------------------------------------------------------------------------
// Polls & voting
// ---------------------------------------------------------------------------
export async function createPoll(db, channelId, input) {
  return rpc(db, 'community_poll_create', { p_channel_id: validateUuid(channelId, 'Channel'), ...validatePollInput(input) });
}
export const votePoll = (db, pollId, optionIds) =>
  rpc(db, 'community_poll_vote', { p_poll_id: validateUuid(pollId, 'Poll'), p_option_ids: validatePollVote(optionIds) });
export const setPollStatus = (db, pollId, status) => {
  // Validate here as well as in SQL: silently mapping unknown input to 'open'
  // would let a malformed request reopen a poll.
  if (status !== 'open' && status !== 'closed') {
    throw new CommunityError(400, 'invalid_status', 'Poll status must be "open" or "closed".');
  }
  return rpc(db, 'community_poll_set_status', { p_poll_id: validateUuid(pollId, 'Poll'), p_status: status });
};

/** Per-user poll states for a batch of poll ids (catch-up refresh). */
export const pollStates = (db, pollIds) => {
  const ids = (Array.isArray(pollIds) ? pollIds : [])
    .filter((id) => typeof id === 'string' && /^[0-9a-f-]{36}$/i.test(id))
    .slice(0, 25);
  if (ids.length === 0) return Promise.resolve([]);
  return rpc(db, 'community_poll_states', { p_poll_ids: ids });
};

// ---------------------------------------------------------------------------
// Mention groups
// ---------------------------------------------------------------------------
export const listMentionGroups = (db, communityId) => rpc(db, 'community_mention_group_list', { p_community_id: validateUuid(communityId, 'Community') });
const groupArgs = (input) => {
  const { name, description, joinPolicy } = validateGroupInput(input);
  return { p_name: name, p_description: description, p_join_policy: joinPolicy };
};
export const createMentionGroup = (db, communityId, input) => {
  const args = groupArgs(input);
  return rpc(db, 'community_mention_group_create', { p_community_id: validateUuid(communityId, 'Community'), ...args, p_join_policy: args.p_join_policy ?? 'open' });
};
export const updateMentionGroup = (db, groupId, input) =>
  rpc(db, 'community_mention_group_update', { p_group_id: validateUuid(groupId, 'Group'), ...groupArgs(input) });
export const deleteMentionGroup = (db, groupId) => rpc(db, 'community_mention_group_delete', { p_group_id: validateUuid(groupId, 'Group') });
export const joinMentionGroup = (db, groupId) => rpc(db, 'community_mention_group_join', { p_group_id: validateUuid(groupId, 'Group') });
export const leaveMentionGroup = (db, groupId) => rpc(db, 'community_mention_group_leave', { p_group_id: validateUuid(groupId, 'Group') });
export const setMentionGroupMember = (db, groupId, userId, active) =>
  rpc(db, 'community_mention_group_set_member', { p_group_id: validateUuid(groupId, 'Group'), p_user_id: validateUuid(userId, 'Member'), p_active: Boolean(active) });
export const listMentionGroupMembers = (db, groupId, { offset = 0, limit = 50 } = {}) =>
  rpc(db, 'community_mention_group_member_list', { p_group_id: validateUuid(groupId, 'Group'), p_offset, p_limit });
