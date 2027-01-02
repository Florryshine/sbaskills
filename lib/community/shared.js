// Shared constants and pure helpers for the SBA community feature.
// No React, no Supabase: safe to import from server routes, client components
// and unit tests alike.

export const COMMUNITY_LIMITS = Object.freeze({
  messageMaxLength: 4000,
  announcementMinLength: 10,
  attachmentsPerMessage: 5,
  mentionsPerMessage: 10,
  pageSizeDefault: 50,
  pageSizeMax: 100,
  pinnedPerChannel: 10,
  searchQueryMaxLength: 200,
  searchOffsetMax: 500,
  mentionGroupsPerMessage: 5,
  groupsPerCommunity: 50,
  groupDescriptionMaxLength: 200,
  pollQuestionMinLength: 3,
  pollQuestionMaxLength: 300,
  pollOptionsMin: 2,
  pollOptionsMax: 10,
  pollOptionMaxLength: 120,
  pollClosesMinMinutes: 5,
  pollClosesMaxDays: 90,
});

// What a student may upload. Sizes are bytes.
export const ATTACHMENT_POLICY = Object.freeze({
  image: { mimes: ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif'], maxBytes: 5 * 1024 * 1024, label: 'Image' },
  file: {
    mimes: [
      'application/pdf',
      'application/msword',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/vnd.ms-powerpoint',
      'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      'application/vnd.ms-excel',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'text/plain',
      'application/zip',
    ],
    maxBytes: 20 * 1024 * 1024,
    label: 'Document',
  },
  audio: {
    mimes: ['audio/webm', 'audio/mp4', 'audio/ogg', 'audio/mpeg', 'audio/wav', 'audio/x-wav', 'audio/x-m4a'],
    maxBytes: 10 * 1024 * 1024,
    label: 'Voice note',
  },
});

const EXTENSIONS = {
  'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'image/avif': 'avif',
  'application/pdf': 'pdf', 'application/msword': 'doc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/vnd.ms-powerpoint': 'ppt',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'pptx',
  'application/vnd.ms-excel': 'xls',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
  'text/plain': 'txt', 'application/zip': 'zip',
  'audio/webm': 'webm', 'audio/mp4': 'm4a', 'audio/ogg': 'ogg', 'audio/mpeg': 'mp3', 'audio/wav': 'wav',
  'audio/x-wav': 'wav', 'audio/x-m4a': 'm4a',
};

export const DEFAULT_REACTIONS = Object.freeze(['👍', '❤️', '😂', '🎉', '🤔', '🙏']);

// Compact message affordances are limited to the newest messages in the loaded channel window.
export function getLatestMessageIds(messages = [], limit = 2) {
  const count = Math.max(0, Math.trunc(Number(limit) || 0));
  if (count === 0) return new Set();
  return new Set((Array.isArray(messages) ? messages : [])
    .slice()
    .sort((a, b) => Number(a?.id || 0) - Number(b?.id || 0))
    .slice(-count)
    .map((message) => message.id));
}

export const COMMUNITY_STICKERS = Object.freeze([
  { emoji: '🙋', label: 'I have a question' },
  { emoji: '😕', label: "I don't understand" },
  { emoji: '👍', label: 'Good' },
  { emoji: '💡', label: 'I understand' },
  { emoji: '👏', label: 'Clapping' },
  { emoji: '🔥', label: 'Fire' },
  { emoji: '😊', label: 'Happy' },
  { emoji: '😂', label: 'Laugh' },
]);

export const REPORT_REASONS = Object.freeze([
  { value: 'spam', label: 'Spam or advertising' },
  { value: 'abuse', label: 'Insults or bad language' },
  { value: 'harassment', label: 'Bullying or harassment' },
  { value: 'cheating', label: 'Exam malpractice or cheating' },
  { value: 'off_topic', label: 'Not relevant to the channel' },
  { value: 'other', label: 'Something else' },
]);

export class CommunityError extends Error {
  constructor(status, code, message, extra = {}) {
    super(message);
    this.name = 'CommunityError';
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}

export function isCommunityStaff(profileRole) {
  return profileRole === 'admin' || profileRole === 'tutor';
}

// ---------------------------------------------------------------------------
// Input validation
// ---------------------------------------------------------------------------

export function normalizeContent(content) {
  if (content === undefined || content === null) return '';
  if (typeof content !== 'string') throw new CommunityError(400, 'invalid_content', 'Message text must be a string.');
  // Strip control characters except tab/newline, collapse CRLF, trim.
  return content.replace(/\r\n/g, '\n').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim();
}

export function normalizeAttachmentMime(mime) {
  // Browsers may include codec parameters or use non-standard image aliases.
  const value = String(mime || '').split(';', 1)[0].trim().toLowerCase();
  return ({ 'image/jpg': 'image/jpeg', 'image/pjpeg': 'image/jpeg', 'image/x-png': 'image/png' })[value] || value;
}

export function resolveAttachmentMime(mime, filename = '') {
  const normalized = normalizeAttachmentMime(mime);
  if (normalized && normalized !== 'application/octet-stream') return normalized;
  const extension = String(filename).split('.').pop()?.toLowerCase();
  return ({ jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', avif: 'image/avif', pdf: 'application/pdf', doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', ppt: 'application/vnd.ms-powerpoint', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', txt: 'text/plain', zip: 'application/zip' })[extension] || '';
}

export function extensionForMime(mime) {
  return EXTENSIONS[mime] || null;
}

export function kindForMime(mime) {
  for (const [kind, policy] of Object.entries(ATTACHMENT_POLICY)) {
    if (policy.mimes.includes(mime)) return kind;
  }
  return null;
}

/** Validate the metadata of attachments that accompany a message. */
export function validateAttachments(attachments, { allowedUrlPrefix } = {}) {
  if (attachments === undefined || attachments === null) return [];
  if (!Array.isArray(attachments)) {
    throw new CommunityError(400, 'invalid_attachments', 'Attachments must be a list.');
  }
  if (attachments.length > COMMUNITY_LIMITS.attachmentsPerMessage) {
    throw new CommunityError(400, 'too_many_attachments', `A message can have at most ${COMMUNITY_LIMITS.attachmentsPerMessage} attachments.`);
  }
  return attachments.map((a) => {
    if (!a || typeof a !== 'object') throw new CommunityError(400, 'invalid_attachment', 'Invalid attachment.');
    const kind = a.kind;
    const url = typeof a.url === 'string' ? a.url : '';
    const mime = normalizeAttachmentMime(a.mime);
    const size = Number(a.size);
    if (!ATTACHMENT_POLICY[kind]) throw new CommunityError(400, 'invalid_attachment', 'Unsupported attachment type.');
    if (!url.startsWith('https://')) throw new CommunityError(400, 'invalid_attachment', 'Attachments must use HTTPS URLs.');
    if (url.length > 2048) throw new CommunityError(400, 'invalid_attachment', 'Attachment URL is too long.');
    if (allowedUrlPrefix && !url.startsWith(allowedUrlPrefix)) {
      throw new CommunityError(400, 'invalid_attachment', 'Attachments must be uploaded to this community.');
    }
    if (mime && !ATTACHMENT_POLICY[kind].mimes.includes(mime)) {
      throw new CommunityError(400, 'invalid_attachment', 'That file type is not supported.');
    }
    if (!Number.isFinite(size) || size < 0 || size > ATTACHMENT_POLICY[kind].maxBytes) {
      throw new CommunityError(400, 'attachment_too_large', `${ATTACHMENT_POLICY[kind].label} is too large (max ${Math.round(ATTACHMENT_POLICY[kind].maxBytes / 1024 / 1024)} MB).`);
    }
    const clean = {
      kind,
      url,
      name: String(a.name || 'file').slice(0, 200),
      mime: mime.slice(0, 100),
      size: Math.round(size),
    };
    if (kind === 'image') {
      const w = Number(a.width), h = Number(a.height);
      if (w > 0 && h > 0) { clean.width = Math.round(w); clean.height = Math.round(h); }
    }
    if (kind === 'audio') {
      const d = Number(a.duration);
      if (d > 0) clean.duration = Math.round(d * 10) / 10;
    }
    return clean;
  });
}

export function validateMentionIds(ids) {
  if (ids === undefined || ids === null) return [];
  if (!Array.isArray(ids)) throw new CommunityError(400, 'invalid_mentions', 'Mentions must be a list.');
  const unique = [...new Set(ids.filter((id) => typeof id === 'string' && /^[0-9a-f-]{36}$/i.test(id)))];
  if (unique.length > COMMUNITY_LIMITS.mentionsPerMessage) {
    throw new CommunityError(400, 'too_many_mentions', `You can mention at most ${COMMUNITY_LIMITS.mentionsPerMessage} people in one message.`);
  }
  return unique;
}

/** Group ids for an @group mention (staff only; the database enforces who may use them). */
export function validateMentionGroups(ids) {
  if (ids === undefined || ids === null) return [];
  if (!Array.isArray(ids)) throw new CommunityError(400, 'invalid_mentions', 'Group mentions must be a list.');
  const unique = [...new Set(ids.filter((id) => typeof id === 'string' && /^[0-9a-f-]{36}$/i.test(id)))];
  if (unique.length > COMMUNITY_LIMITS.mentionGroupsPerMessage) {
    throw new CommunityError(400, 'too_many_mentions', `You can mention at most ${COMMUNITY_LIMITS.mentionGroupsPerMessage} groups in one message.`);
  }
  return unique;
}

/** Poll definition for community_poll_create. Returns clean RPC arguments. */
export function validatePollInput({ question, options, maxChoices, resultsVisibility, closesAt } = {}) {
  const q = normalizeContent(question);
  if (q.length < COMMUNITY_LIMITS.pollQuestionMinLength || q.length > COMMUNITY_LIMITS.pollQuestionMaxLength) {
    throw new CommunityError(400, 'invalid_question', `Poll questions must be between ${COMMUNITY_LIMITS.pollQuestionMinLength} and ${COMMUNITY_LIMITS.pollQuestionMaxLength} characters.`);
  }
  if (!Array.isArray(options)) throw new CommunityError(400, 'invalid_options', 'Poll options must be a list.');
  const clean = options.slice(0, COMMUNITY_LIMITS.pollOptionsMax + 1).map((o) => String(o ?? '').trim()).filter(Boolean);
  if (clean.length < COMMUNITY_LIMITS.pollOptionsMin || clean.length > COMMUNITY_LIMITS.pollOptionsMax) {
    throw new CommunityError(400, 'invalid_options', `A poll needs between ${COMMUNITY_LIMITS.pollOptionsMin} and ${COMMUNITY_LIMITS.pollOptionsMax} options.`);
  }
  if (clean.some((o) => o.length > COMMUNITY_LIMITS.pollOptionMaxLength)) {
    throw new CommunityError(400, 'invalid_options', `Poll options are limited to ${COMMUNITY_LIMITS.pollOptionMaxLength} characters.`);
  }
  if (new Set(clean.map((o) => o.toLowerCase())).size !== clean.length) {
    throw new CommunityError(400, 'invalid_options', 'Poll options must be different.');
  }
  const max = Number.isInteger(maxChoices) ? maxChoices : 1;
  if (max < 1 || max > clean.length) throw new CommunityError(400, 'invalid_choices', 'Choose a valid number of options voters may pick.');
  const visibility = ['after_vote', 'always', 'when_closed'].includes(resultsVisibility) ? resultsVisibility : 'after_vote';
  let closes = null;
  if (closesAt !== undefined && closesAt !== null && closesAt !== '') {
    const when = new Date(closesAt);
    if (Number.isNaN(when.getTime())) throw new CommunityError(400, 'invalid_closes_at', 'The closing time is not a valid date.');
    closes = when.toISOString();
  }
  return { p_question: q, p_options: clean, p_max_choices: max, p_results_visibility: visibility, p_closes_at: closes };
}

/** A ballot: the option indexes the member chose. */
export function validatePollVote(optionIds) {
  if (!Array.isArray(optionIds) || optionIds.length === 0) throw new CommunityError(400, 'invalid_vote', 'Choose at least one option.');
  if (optionIds.length > COMMUNITY_LIMITS.pollOptionsMax) throw new CommunityError(400, 'invalid_vote', 'Too many options selected.');
  return optionIds.map((o) => {
    const n = Number(o);
    if (!Number.isInteger(n) || n < 0 || n >= COMMUNITY_LIMITS.pollOptionsMax) throw new CommunityError(400, 'invalid_vote', 'Invalid poll option.');
    return n;
  });
}

/** Mention-group settings (name, description, join policy). */
export function validateGroupInput({ name, description, joinPolicy } = {}) {
  const cleanName = String(name ?? '').trim();
  if (cleanName.length < 2 || cleanName.length > 40) throw new CommunityError(400, 'invalid_name', 'Group names must be between 2 and 40 characters.');
  const cleanDescription = String(description ?? '').trim();
  if (cleanDescription.length > COMMUNITY_LIMITS.groupDescriptionMaxLength) {
    throw new CommunityError(400, 'invalid_description', `Group descriptions are limited to ${COMMUNITY_LIMITS.groupDescriptionMaxLength} characters.`);
  }
  const policy = joinPolicy === undefined || joinPolicy === null ? null : String(joinPolicy);
  if (policy !== null && !['open', 'approval'].includes(policy)) throw new CommunityError(400, 'invalid_join_policy', 'Invalid join policy.');
  return { name: cleanName, description: cleanDescription, joinPolicy: policy };
}

export function validateUuid(value, field) {
  if (typeof value !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)) {
    throw new CommunityError(400, 'invalid_id', `${field || 'Identifier'} is not valid.`);
  }
  return value;
}

export function validateMessageId(value, field) {
  const n = Number(value);
  if (!Number.isInteger(n) || n <= 0) throw new CommunityError(400, 'invalid_id', `${field || 'Message'} is not valid.`);
  return n;
}

export function validateEmoji(emoji) {
  if (typeof emoji !== 'string') throw new CommunityError(400, 'invalid_reaction', 'Choose a reaction.');
  const trimmed = emoji.trim();
  // Count code points (an emoji such as ❤️ is two code points) and reject anything printable-ASCII.
  const points = [...trimmed];
  if (points.length === 0 || points.length > 8 || trimmed.length > 16 || /^[\w\s]+$/.test(trimmed)) {
    throw new CommunityError(400, 'invalid_reaction', 'That is not a valid reaction.');
  }
  return trimmed;
}

export function clampPageSize(value, fallback = COMMUNITY_LIMITS.pageSizeDefault) {
  if (value === null || value === undefined || value === '') return fallback;
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(Math.max(Math.trunc(n), 1), COMMUNITY_LIMITS.pageSizeMax);
}

export function validateSearchQuery(query) {
  const q = typeof query === 'string' ? query.trim().slice(0, COMMUNITY_LIMITS.searchQueryMaxLength) : '';
  if (q.length < 2) throw new CommunityError(400, 'query_too_short', 'Type at least two characters to search.');
  return q;
}

// ---------------------------------------------------------------------------
// Message rendering (client-side): split plain text into safe tokens.
// Content is ALWAYS rendered as text; only https URLs become links and
// @mentions of known members become highlighted chips.
// ---------------------------------------------------------------------------

// `mentions` are the people mentioned in this message ({ user_id, name }).
// `extras` adds the mass mentions: { everyone: boolean, groups: [{ id, name }] }.
export function tokenizeMessageContent(content, mentions = [], extras = {}) {
  const names = [...mentions].sort((a, b) => b.name.length - a.name.length);
  const groups = [...(extras.groups || [])].sort((a, b) => b.name.length - a.name.length);
  const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(
    [
      'https?://[^\\s<>"\')\\]]+',
      ...names.map((m) => '@' + escape(m.name)),
      ...groups.map((g) => '@' + escape(g.name)),
      ...(extras.everyone ? ['@everyone'] : []),
      '@[\\w.]+',
    ].join('|'),
    'g'
  );
  const tokens = [];
  let last = 0;
  const text = String(content || '');
  for (const match of text.matchAll(pattern)) {
    const index = match.index;
    if (index > last) tokens.push({ type: 'text', value: text.slice(last, index) });
    const value = match[0];
    if (/^https?:\/\//i.test(value)) {
      const trailing = value.match(/[.,;:!?]+$/);
      tokens.push({ type: 'link', value: value.replace(/[.,;:!?]+$/, '') });
      if (trailing) tokens.push({ type: 'text', value: trailing[0] });
    } else {
      const name = value.slice(1);
      const mention = mentions.find((m) => m.name === name);
      const group = groups.find((g) => g.name === name);
      if (mention) tokens.push({ type: 'mention', value, userId: mention.user_id });
      else if (group) tokens.push({ type: 'mention', value, scope: 'group', groupId: group.id });
      else if (extras.everyone && name === 'everyone') tokens.push({ type: 'mention', value, scope: 'everyone' });
      else tokens.push({ type: 'text', value });
    }
    last = index + value.length;
  }
  if (last < text.length) tokens.push({ type: 'text', value: text.slice(last) });
  // Merge neighbouring text tokens so consumers get clean runs.
  return tokens.reduce((acc, token) => {
    const prev = acc[acc.length - 1];
    if (token.type === 'text' && prev && prev.type === 'text') prev.value += token.value;
    else acc.push(token);
    return acc;
  }, []);
}

export function truncate(text, max = 140) {
  const s = String(text || '');
  return s.length > max ? s.slice(0, max - 1) + '…' : s;
}

// ---------------------------------------------------------------------------
// Realtime channel/event names (Supabase Broadcast). Keep in sync with the
// client hook and the server broadcast helper.
// ---------------------------------------------------------------------------

export const REALTIME_EVENTS = Object.freeze({
  MESSAGE_NEW: 'message:new',
  MESSAGE_UPDATED: 'message:updated',
  MESSAGE_DELETED: 'message:deleted',
  MESSAGE_REACTION: 'message:reaction',
  MESSAGE_PINNED: 'message:pinned',
  TYPING: 'typing',
  POLL_UPDATED: 'poll:updated',
});

export function realtimeChannelName(channelId) {
  return `community:channel:${channelId}`;
}

export function liveChannelName(sessionId) {
  return `community:live:${sessionId}`;
}

// ---------------------------------------------------------------------------
// Timing (ms) used by the client to stay cheap: fetch-based catch-up is the
// source of truth, Broadcast is only a nudge.
// ---------------------------------------------------------------------------

export const CLIENT_TIMING = Object.freeze({
  catchUpIntervalMs: 45000,
  unreadIntervalMs: 60000,
  typingThrottleMs: 1500,
  typingExpireMs: 6000,
  liveHandsPollMs: 8000,
  liveHeartbeatMs: 60000,
});

// ---------------------------------------------------------------------------
// Error mapping: SQLSTATE / custom codes raised by the migration → HTTP status.
// ---------------------------------------------------------------------------
// SQLSTATE / custom codes raised by the migration → HTTP status + stable code.
const STATUS_BY_CODE = {
  '28000': 401,
  '42501': 403,
  'P0002': 404,
  '22023': 400,
  '23514': 400,
  '23505': 409,
  '23503': 409,
  SB001: 429, // slow mode
  SB002: 429, // per-minute rate limit
  SB003: 409, // hand already raised
  SB004: 409, // live room full
  SB005: 403, // mass mention (@everyone / group) by a non-staff member
  SB006: 429, // mass-mention cooldown
  SB007: 409, // poll is closed
};

const MESSAGE_BY_CODE = {
  '28000': 'Please sign in again.',
  '42501': 'You do not have permission to do that.',
  'P0002': 'Not found.',
};

/** Convert any error thrown by a Supabase/PostgREST call into a CommunityError. */
export function toCommunityError(error, fallback = 'Something went wrong. Please try again.') {
  if (error instanceof CommunityError) return error;
  const code = error?.code || '';
  const message = String(error?.message || fallback);
  const status = STATUS_BY_CODE[code] ?? (error?.status >= 400 ? error.status : 500);
  // For permission/not-found errors, return the database's specific, user-safe
  // message (e.g. "You are muted in this community") rather than a generic one.
  return new CommunityError(status, code || 'server_error', message, { details: error?.details });
}

