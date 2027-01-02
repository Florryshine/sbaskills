// Unit tests for the community library's pure logic, the service layer (with a
// fake Supabase client), LiveKit token minting + webhook verification (real
// JWTs) and R2 signing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, createHash } from 'node:crypto';

const shared = await import('../../lib/community/shared.js');
const service = await import('../../lib/community/service.js');
const livekit = await import('../../lib/community/livekit.js');
const r2 = await import('../../lib/community/r2.js');
const notifications = await import('../../lib/community/notifications.js');

const {
  CommunityError, normalizeContent, validateAttachments, validateMentionIds, validateEmoji, tokenizeMessageContent,
  clampPageSize, validateSearchQuery, isCommunityStaff, normalizeAttachmentMime, resolveAttachmentMime,
} = shared;

async function expectCommunityError(fn, status, code) {
  try {
    await fn();
  } catch (error) {
    assert.ok(error instanceof CommunityError, `expected CommunityError, got ${error.name}: ${error.message}`);
    assert.equal(error.status, status);
    if (code) assert.equal(error.code, code);
    return error;
  }
  throw new Error(`expected a ${status} CommunityError`);
}

// ---------------------------------------------------------------------------
// shared.js
// ---------------------------------------------------------------------------
test('content is normalised: CRLF, control characters, trimming; non-strings rejected', () => {
  assert.equal(normalizeContent('  hi\r\nthere \u0000!  '), 'hi\nthere !');
  assert.equal(normalizeContent(undefined), '');
  assert.equal(normalizeContent(null), '');
  assert.throws(() => normalizeContent(42), /string/);
});

test('Android and browser image MIME aliases resolve to supported canonical image types', () => {
  assert.equal(resolveAttachmentMime('image/jpg', 'photo.jpg'), 'image/jpeg');
  assert.equal(resolveAttachmentMime('image/pjpeg', 'photo.jpeg'), 'image/jpeg');
  assert.equal(resolveAttachmentMime('', 'photo.PNG'), 'image/png');
  assert.equal(resolveAttachmentMime('image/avif', 'photo.avif'), 'image/avif');
  assert.equal(resolveAttachmentMime('image/heic', 'photo.heic'), 'image/heic');
});

test('attachment MIME parameters from MediaRecorder are normalized before policy validation', () => {
  assert.equal(normalizeAttachmentMime('audio/webm;codecs=opus'), 'audio/webm');
  assert.equal(normalizeAttachmentMime(' Audio/MP4 ; codecs=mp4a.40.2 '), 'audio/mp4');
  const prefix = 'https://files.sba/community/c1/';
  const audio = validateAttachments([{ kind: 'audio', url: prefix + 'voice.webm', mime: 'audio/webm;codecs=opus', size: 100 }]);
  assert.equal(audio[0].mime, 'audio/webm');
});

test('attachments are validated against the policy and the community URL prefix', () => {
  const prefix = 'https://files.sba/community/c1/';
  const ok = validateAttachments([
    { kind: 'image', url: prefix + 'a.jpg', mime: 'image/jpeg', size: 1000, width: 800, height: 600 },
    { kind: 'file', url: prefix + 'b.pdf', mime: 'application/pdf', size: 20000000 },
    { kind: 'audio', url: prefix + 'c.webm', mime: 'audio/webm', size: 500, duration: 4.26 },
  ], { allowedUrlPrefix: prefix });
  assert.equal(ok.length, 3);
  assert.deepEqual({ width: ok[0].width, height: ok[0].height }, { width: 800, height: 600 });
  assert.equal(ok[2].duration, 4.3);

  assert.throws(() => validateAttachments([{ kind: 'image', url: prefix + 'a.jpg', mime: 'image/jpeg', size: 6 * 1024 * 1024 }], { allowedUrlPrefix: prefix }), /too large/);
  assert.throws(() => validateAttachments([{ kind: 'file', url: prefix + 'a.exe', mime: 'application/x-msdownload', size: 10 }], { allowedUrlPrefix: prefix }), /not supported/);
  assert.throws(() => validateAttachments([{ kind: 'file', url: 'http://files.sba/community/c1/a.pdf', mime: 'application/pdf', size: 10 }], { allowedUrlPrefix: prefix }), /HTTPS/);
  assert.throws(() => validateAttachments([{ kind: 'file', url: 'https://files.sba/community/OTHER/a.pdf', mime: 'application/pdf', size: 10 }], { allowedUrlPrefix: prefix }), /this community/);
  assert.throws(() => validateAttachments([{ kind: 'file', url: prefix + 'a.pdf', mime: 'application/pdf', size: -1 }], { allowedUrlPrefix: prefix }), /too large|invalid/i);
  assert.throws(() => validateAttachments(Array(6).fill({ kind: 'file', url: prefix + 'a.pdf', mime: 'application/pdf', size: 1 })), /at most 5/);
  assert.throws(() => validateAttachments('nope'), /list/);
  assert.deepEqual(validateAttachments(undefined, { allowedUrlPrefix: prefix }), []);
});

test('mentions, emoji, ids and page sizes are validated', () => {
  const a = '11111111-1111-1111-1111-111111111111';
  const b = '22222222-2222-2222-2222-222222222222';
  assert.deepEqual(validateMentionIds([a, a, b, 'junk', 3]), [a, b]);
  assert.deepEqual(validateMentionIds(undefined), []);
  assert.throws(() => validateMentionIds(Array.from({ length: 11 }, (_, i) => String(i).padStart(8, '0') + '-1111-1111-1111-111111111111')), /at most 10/);
  assert.throws(() => validateMentionIds('x'), /list/);
  assert.equal(validateEmoji('  🎉 '), '🎉');
  assert.equal(validateEmoji('❤️'), '❤️');
  assert.throws(() => validateEmoji(''), /valid reaction/);
  assert.throws(() => validateEmoji('ok'), /valid reaction/);
  assert.throws(() => validateEmoji('👍'.repeat(9)), /valid reaction/);
  assert.equal(clampPageSize('500'), 100);
  assert.equal(clampPageSize('0'), 1);
  assert.equal(clampPageSize('abc'), 50);
  assert.equal(clampPageSize(null), 50, 'missing limit → default (Number(null) would be 0)');
  assert.equal(clampPageSize(''), 50);
  assert.throws(() => validateSearchQuery('a'), /two characters/);
  assert.equal(validateSearchQuery('  quadratic equations  '), 'quadratic equations');
  assert.equal(isCommunityStaff('tutor'), true);
  assert.equal(isCommunityStaff('admin'), true);
  assert.equal(isCommunityStaff('student'), false);
  assert.equal(isCommunityStaff('teacher'), false, 'school teachers are not community staff');
});

test('message rendering tokenises links and @mentions without ever producing HTML', () => {
  const mentions = [{ user_id: 'u1', name: 'Ada Student' }, { user_id: 'u2', name: 'Ada' }];
  const tokens = tokenizeMessageContent('Hello @Ada Student, see https://sba.ng/x?y=1. and @Ada @Unknown <b>bold</b>', mentions);
  assert.deepEqual(tokens, [
    { type: 'text', value: 'Hello ' },
    { type: 'mention', value: '@Ada Student', userId: 'u1' },
    { type: 'text', value: ', see ' },
    { type: 'link', value: 'https://sba.ng/x?y=1' },
    { type: 'text', value: '. and ' },
    { type: 'mention', value: '@Ada', userId: 'u2' },
    { type: 'text', value: ' @Unknown <b>bold</b>' },
  ]);
  assert.deepEqual(tokenizeMessageContent('', []), []);
});

// ---------------------------------------------------------------------------
// errors.js
// ---------------------------------------------------------------------------
test('database errors map to stable HTTP statuses', () => {
  const map = (code, message = 'm') => shared.toCommunityError({ code, message });
  const muted = map('42501', 'You are muted in this community');
  assert.equal(muted.status, 403);
  assert.match(muted.message, /muted/, 'the database message is preserved');
  assert.equal(map('P0002').status, 404);
  assert.equal(map('22023').status, 400);
  assert.equal(map('SB001').status, 429);
  assert.equal(map('SB002').status, 429);
  assert.equal(map('SB004').status, 409);
  assert.equal(map('28000').status, 401);
  assert.equal(map('XX000').status, 500);
  assert.equal(shared.toCommunityError(new CommunityError(418, 'teapot', 'x')).status, 418);
});

// ---------------------------------------------------------------------------
// service.js with a fake Supabase client
// ---------------------------------------------------------------------------
function fakeDb({ rpcResults = {} } = {}) {
  const calls = [];
  return {
    calls,
    auth: { getUser: async () => ({ data: { user: { id: 'me' } } }) },
    rpc: async (name, args) => {
      calls.push({ name, args });
      if (rpcResults[name] instanceof Error) return { data: null, error: { code: rpcResults[name].code, message: rpcResults[name].message } };
      return { data: rpcResults[name] ?? [], error: null };
    },
    from: () => ({
      select: () => {
        const chain = {
          maybeSingle: async () => ({ data: null, error: null }),
          order: async () => ({ data: [], error: null }),
          in: async () => ({ data: [] }),
          eq: () => chain,
        };
        return chain;
      },
      insert: () => ({ select: () => ({ single: async () => ({ data: {}, error: null }) }) }),
      update: () => ({ eq: () => ({ eq: async () => ({ error: null }) }) }),
    }),
  };
}

test('sendMessage normalises input and forwards typed arguments to the SQL function', async () => {
  const db = fakeDb({ rpcResults: { community_send_message: { message: { id: 7 }, notify_user_ids: ['u'] } } });
  const result = await service.sendMessage(db, {
    channelId: '11111111-1111-1111-1111-111111111111',
    content: '  hello  ',
    attachments: [{ kind: 'image', url: 'https://f/community/11111111-1111-1111-1111-111111111111/a.jpg', mime: 'image/jpeg', size: 10 }],
    replyToId: '12',
    mentionUserIds: ['22222222-2222-2222-2222-222222222222'],
    allowedUrlPrefix: 'https://f/community/11111111-1111-1111-1111-111111111111/',
  });
  assert.equal(result.message.id, 7);
  const call = db.calls[0];
  assert.equal(call.name, 'community_send_message');
  assert.equal(call.args.p_content, 'hello');
  assert.equal(call.args.p_reply_to_id, 12);
  assert.deepEqual(call.args.p_mention_user_ids, ['22222222-2222-2222-2222-222222222222']);
  // PostgREST binds RPC arguments as-is: a jsonb parameter must receive a
  // real array. A pre-stringified value arrives as a string scalar and the
  // SQL type check rejects it (the "at most 5 attachments" outage).
  assert.ok(Array.isArray(call.args.p_attachments), 'attachments must be a real array, never a pre-stringified string');
  assert.equal(call.args.p_attachments.length, 1);
  assert.equal(call.args.p_attachments[0].kind, 'image');

  // Zero attachments must serialize as an empty array, not the string "[]".
  const plain = fakeDb({ rpcResults: { community_send_message: { message: { id: 8 }, notify_user_ids: [] } } });
  await service.sendMessage(plain, { channelId: '11111111-1111-1111-1111-111111111111', content: 'Hi' });
  assert.deepEqual(plain.calls[0].args.p_attachments, []);
});

test('sendMessage rejects bad input before touching the database and surfaces SQL errors', async () => {
  const db = fakeDb();
  await expectCommunityError(() => service.sendMessage(db, { channelId: 'nope', content: 'x' }), 400, 'invalid_id');
  await expectCommunityError(() => service.sendMessage(db, { channelId: '11111111-1111-1111-1111-111111111111', content: 'x'.repeat(4001) }), 400, 'message_too_long');
  await expectCommunityError(() => service.sendMessage(db, { channelId: '11111111-1111-1111-1111-111111111111', content: 'x', attachments: [{ kind: 'file', url: 'https://evil/x.pdf', mime: 'application/pdf', size: 1 }], allowedUrlPrefix: 'https://f/community/x/' }), 400, 'invalid_attachment');
  assert.equal(db.calls.length, 0, 'nothing reached the database');

  const denied = fakeDb({ rpcResults: { community_send_message: Object.assign(new Error('You are muted in this community'), { code: '42501' }) } });
  const error = await service.sendMessage(denied, { channelId: '11111111-1111-1111-1111-111111111111', content: 'x' }).catch((e) => e);
  assert.equal(shared.toCommunityError(error).status, 403);
});

test('listMessages builds cursors and reports hasMore; search and member search clamp inputs', async () => {
  const rows = Array.from({ length: 50 }, (_, i) => ({ id: 100 - i }));
  const db = fakeDb({ rpcResults: { community_messages_list: rows, community_search: [{ id: 1 }], community_member_search: [{ user_id: 'u', full_name: 'Ada' }] } });
  const page = await service.listMessages(db, '11111111-1111-1111-1111-111111111111', { before: '101', limit: '50' });
  assert.equal(page.rows.length, 50);
  assert.equal(page.hasMore, true);
  assert.deepEqual(db.calls[0].args, { p_channel_id: '11111111-1111-1111-1111-111111111111', p_before_id: 101, p_after_id: null, p_limit: 50 });
  await service.listMessages(db, '11111111-1111-1111-1111-111111111111', { after: '5', limit: '999' });
  assert.equal(db.calls[1].args.p_limit, 100);
  await expectCommunityError(() => service.listMessages(db, '11111111-1111-1111-1111-111111111111', { before: '-1' }), 400, 'invalid_id');
  await expectCommunityError(() => service.searchMessages(db, '11111111-1111-1111-1111-111111111111', 'x'), 400, 'query_too_short');
  const hits = await service.searchMessages(db, '11111111-1111-1111-1111-111111111111', 'photos', { offset: '99999' });
  assert.equal(hits.length, 1);
  assert.equal(db.calls.at(-1).args.p_offset, 500, 'search offset is capped');
  const people = await service.memberSearch(db, '11111111-1111-1111-1111-111111111111', 'ad', { limit: '500' });
  assert.equal(people.length, 1);
  assert.equal(db.calls.at(-1).args.p_limit, 50);
});

// ---------------------------------------------------------------------------
// notifications.js with a fake service-role client
// ---------------------------------------------------------------------------
test('notification fan-out skips users who already have the dedupe key and inserts in batches', async () => {
  const inserted = [];
  const admin = {
    from: () => ({
      select: () => {
        const chain = { eq: () => chain, in: async (col, ids) => ({ data: ids[0] === 'u1' ? [{ user_id: 'u1' }] : [], error: null }) };
        return chain;
      },
      insert: async (rows) => { inserted.push(...(Array.isArray(rows) ? rows : [rows])); return { error: null }; },
    }),
  };
  const result = await notifications.notifyMessageTargets({
    admin,
    userIds: ['u1', 'u2', 'u2', null],
    message: { id: 99, reply_to_id: 50, content: 'Thanks!', author_name: 'Ada', channel_id: 'c' },
    community: { id: 'c1', slug: 'mathematics', name: 'Mathematics' },
    dedupeKey: 'community-message:99',
  });
  assert.equal(result.notified, 1);
  assert.equal(inserted.length, 1);
  assert.equal(inserted[0].user_id, 'u2');
  assert.equal(inserted[0].type, 'COMMUNITY_MESSAGE');
  assert.equal(inserted[0].metadata.dedupe_key, 'community-message:99');
  assert.match(inserted[0].action_url, /^\/community\/mathematics\/t\/50\?m=99$/);
  assert.deepEqual(await notifications.notifyMessageTargets({ admin, userIds: [], message: {}, community: {} }), { notified: 0 });
});

// ---------------------------------------------------------------------------
// LiveKit: real JWT minting and webhook verification
// ---------------------------------------------------------------------------
const ENV = { LIVEKIT_URL: 'wss://livekit.example.com', LIVEKIT_API_KEY: 'devkey', LIVEKIT_API_SECRET: 'secret-that-is-long-enough-for-hs256-xxxx' };

test('join grants: listeners cannot publish; hosts can publish microphone only', () => {
  const listener = livekit.buildJoinGrants({ roomName: 'r', isHost: false, identity: 'sba_1' });
  assert.equal(listener.grant.canPublish, false);
  assert.equal(listener.grant.canSubscribe, true);
  assert.equal(listener.grant.canPublishData, true);
  const host = livekit.buildJoinGrants({ roomName: 'r', isHost: true, identity: 'sba_1' });
  assert.equal(host.grant.canPublish, true);
  assert.deepEqual(host.grant.canPublishSources, ['microphone']);
  assert.equal(host.grant.roomJoin, true);
});

test('minted tokens carry the right grants and identity; webhooks are verified against the secret', async () => {
  assert.equal(livekit.isLivekitConfigured({}), false);
  await expectCommunityError(() => livekit.mintJoinToken({ roomName: 'r', isHost: false, user: { id: 'a-b-c' }, profile: {}, env: {} }), 503, 'live_not_configured');
  const user = { id: '12345678-1234-1234-1234-123456789abc' };
  const token = await livekit.mintJoinToken({ roomName: 'sba-live-room', isHost: false, user, profile: { full_name: 'Ada', role: 'student' }, env: ENV });
  const claims = await livekit.verifyWebhook(`Bearer ${token}`, ENV);
  assert.equal(claims.sub, livekit.liveIdentity(user.id));
  assert.equal(claims.sub, 'sba_' + user.id.replace(/-/g, ''));
  assert.equal(claims.video.room, 'sba-live-room');
  assert.equal(claims.video.canPublish, false);
  assert.equal(claims.name, 'Ada');
  const hostToken = await livekit.mintJoinToken({ roomName: 'sba-live-room', isHost: true, user, profile: { full_name: 'Ada', role: 'tutor' }, env: ENV });
  const hostClaims = await livekit.verifyWebhook(hostToken, ENV);
  assert.equal(hostClaims.video.canPublish, true);
  const payload = JSON.parse(Buffer.from(hostToken.split('.')[1], 'base64url').toString());
  // Join tokens must not carry a room config: rooms are created server-side
  // (with the session cap) and a token must never auto-create an uncapped room.
  assert.equal(payload.roomConfig, undefined);
  assert.equal(payload.video.room, 'sba-live-room');
  assert.equal(livekit.liveIdentity(user.id).length <= 36, true);

  await assert.rejects(() => livekit.verifyWebhook('Bearer not.a.jwt', ENV), /Invalid webhook signature/);
  await assert.rejects(() => livekit.verifyWebhook('', ENV), /Missing webhook signature/);
  // A token signed with a different secret must be rejected.
  const forged = await livekit.mintJoinToken({ roomName: 'r', isHost: true, user, profile: {}, env: { ...ENV, LIVEKIT_API_SECRET: 'another-secret-that-is-long-enough-xxxx' } });
  await assert.rejects(() => livekit.verifyWebhook(forged, ENV), /Invalid webhook signature/);
  // HS256 sanity: the token header/algorithm is what the SDK produced (not "none").
  const [header] = token.split('.');
  assert.equal(JSON.parse(Buffer.from(header, 'base64url').toString()).alg, 'HS256');
});

test('webhook admission: join tokens are rejected, only recording tokens bound to the exact body pass', async () => {
  const user = { id: '12345678-1234-1234-1234-123456789abc' };
  const body = JSON.stringify({ event: 'egress_ended', egress: { roomName: 'sba-live-room', egressId: 'eg_1' } });
  // A member's join token is signed with the SAME secret, so signature
  // verification alone proves nothing: it must never pass webhook admission.
  const joinToken = await livekit.mintJoinToken({ roomName: 'sba-live-room', isHost: false, user, profile: { full_name: 'Ada', role: 'student' }, env: ENV });
  await expectCommunityError(() => livekit.verifyWebhookEvent(body, `Bearer ${joinToken}`, ENV), 401, 'invalid_webhook');
  const hostJoinToken = await livekit.mintJoinToken({ roomName: 'sba-live-room', isHost: true, user, profile: { full_name: 'Ada', role: 'tutor' }, env: ENV });
  await expectCommunityError(() => livekit.verifyWebhookEvent(body, hostJoinToken, ENV), 401, 'invalid_webhook');

  // A real webhook token commits to the exact body via the sha256 claim.
  const webhookToken = await livekit.mintWebhookToken({ body, roomName: 'sba-live-room', env: ENV });
  const claims = await livekit.verifyWebhookEvent(body, `Bearer ${webhookToken}`, ENV);
  assert.equal(claims.video.roomRecord, true);
  // Replaying the same token against a different body must fail.
  const otherBody = JSON.stringify({ event: 'egress_ended', egress: { roomName: 'sba-live-room', egressId: 'eg_OTHER' } });
  await expectCommunityError(() => livekit.verifyWebhookEvent(otherBody, `Bearer ${webhookToken}`, ENV), 401, 'invalid_webhook');
  // A recording token bound to a different body is refused too.
  const noHash = await livekit.mintWebhookToken({ body: '', roomName: 'sba-live-room', env: ENV });
  await expectCommunityError(() => livekit.verifyWebhookEvent(body, `Bearer ${noHash}`, ENV), 401, 'invalid_webhook');
});

test('recording is refused without storage configuration', async () => {
  assert.equal(livekit.isRecordingConfigured(ENV), false);
  await expectCommunityError(() => livekit.startRecording({ id: 'x', room_name: 'r' }, ENV), 503, 'recording_not_configured');
});

// ---------------------------------------------------------------------------
// R2: upload URL policy and SigV4 DELETE signing
// ---------------------------------------------------------------------------
const R2ENV = {
  R2_ACCOUNT_ID: 'acct', R2_ACCESS_KEY_ID: 'AK', R2_SECRET_ACCESS_KEY: 'SK', R2_BUCKET_NAME: 'sba',
  R2_PUBLIC_BASE_URL: 'https://files.sba.ng/',
};
test('uploads are restricted to allowed types/sizes and scoped to the community path', () => {
  const communityId = '11111111-1111-1111-1111-111111111111';
  const upload = r2.createCommunityUpload({ communityId, contentType: 'image/png', size: 1000, env: R2ENV });
  const voice = r2.createCommunityUpload({ communityId, contentType: 'audio/webm;codecs=opus', size: 1000, env: R2ENV });
  assert.equal(voice.kind, 'audio');
  assert.match(voice.publicUrl, /\.webm$/);
  assert.match(upload.uploadUrl, /^https:\/\/acct\.r2\.cloudflarestorage\.com\/sba\/community\/11111111-1111-1111-1111-111111111111\/\d{4}\/\d{2}\/[0-9a-f-]+\.png/);
  assert.match(upload.publicUrl, /^https:\/\/files\.sba\.ng\/community\//);
  assert.equal(upload.kind, 'image');
  assert.throws(() => r2.createCommunityUpload({ communityId, contentType: 'application/x-msdownload', size: 10, env: R2ENV }), /not supported/);
  assert.throws(() => r2.createCommunityUpload({ communityId, contentType: 'image/png', size: 6 * 1024 * 1024, env: R2ENV }), /at most 5 MB/);
  assert.throws(() => r2.createCommunityUpload({ communityId: '../etc', contentType: 'image/png', size: 1, env: R2ENV }), /not valid/);
  assert.throws(() => r2.createCommunityUpload({ communityId, contentType: 'image/png', size: 1, env: {} }), /not configured/);
  assert.equal(r2.communityUrlPrefix(communityId, R2ENV), 'https://files.sba.ng/community/11111111-1111-1111-1111-111111111111/');
});

test('storage paths are derived only from URLs inside the community prefix; DELETE requests are SigV4-signed', () => {
  const path = 'community/abc/2026/12/x.png';
  assert.equal(r2.storagePathFromUrl('https://files.sba.ng/' + path, R2ENV), path);
  assert.equal(r2.storagePathFromUrl('https://evil.sba.ng/' + path, R2ENV), null);
  assert.equal(r2.storagePathFromUrl('https://files.sba.ng/other/x.png', R2ENV), 'other/x.png');
  const now = new Date('2026-12-30T10:00:00Z');
  const signed = r2.signR2Delete({ storagePath: path, env: R2ENV, now });
  assert.equal(signed.url, 'https://acct.r2.cloudflarestorage.com/sba/community/abc/2026/12/x.png');
  assert.match(signed.headers.Authorization, /^AWS4-HMAC-SHA256 Credential=AK\/20261230\/auto\/s3\/aws4_request, SignedHeaders=host, Signature=[0-9a-f]{64}$/);
  assert.equal(signed.headers['x-amz-date'], '20261230T100000Z');
  // Reproduce the signature independently to prove the canonical request is well-formed.
  const k = (key, part) => createHmac('sha256', key).update(part).digest();
  const expected = k(k(k(k('AWS4SK', '20261230'), 'auto'), 's3'), 'aws4_request');
  const hash = (v) => createHash('sha256').update(v).digest('hex');
  const canonical = ['DELETE', '/sba/community/abc/2026/12/x.png', '', 'host:acct.r2.cloudflarestorage.com\n', 'host', 'UNSIGNED-PAYLOAD'].join('\n');
  const stringToSign = ['AWS4-HMAC-SHA256', '20261230T100000Z', '20261230/auto/s3/aws4_request', hash(canonical)].join('\n');
  assert.equal(signed.headers.Authorization.endsWith(createHmac('sha256', expected).update(stringToSign).digest('hex')), true);
  assert.throws(() => r2.signR2Delete({ storagePath: '../etc/passwd', env: R2ENV }), /Invalid storage path/);
});

// ---------------------------------------------------------------------------
// Polls & voting, @everyone / group mentions
// ---------------------------------------------------------------------------
const C = '11111111-1111-1111-1111-111111111111';
const G = '22222222-2222-2222-2222-222222222222';
test('poll input is validated and normalised before it reaches the database', () => {
  const clean = shared.validatePollInput({ question: '  Best topic?  ', options: [' Waves ', 'Optics', ''], maxChoices: 1, resultsVisibility: 'bogus', closesAt: null });
  assert.equal(clean.p_question, 'Best topic?');
  assert.deepEqual(clean.p_options, ['Waves', 'Optics']);
  assert.equal(clean.p_results_visibility, 'after_vote', 'unknown visibility falls back to the default');
  assert.equal(clean.p_closes_at, null);
  assert.throws(() => shared.validatePollInput({ question: 'ab', options: ['A', 'B'] }), /between 3 and 300/);
  assert.throws(() => shared.validatePollInput({ question: 'Best topic?', options: ['Only one'] }), /between 2 and 10/);
  assert.throws(() => shared.validatePollInput({ question: 'Best topic?', options: ['A', 'a'] }), /must be different/);
  assert.throws(() => shared.validatePollInput({ question: 'Best topic?', options: ['A', 'B'], maxChoices: 3 }), /valid number of options/);
  assert.throws(() => shared.validatePollInput({ question: 'Best topic?', options: ['A', 'B'], closesAt: 'not a date' }), /not a valid date/);
  assert.deepEqual(shared.validatePollVote(['0', 2]), [0, 2]);
  assert.throws(() => shared.validatePollVote([]), /at least one option/);
  assert.throws(() => shared.validatePollVote([11]), /Invalid poll option/);
  assert.throws(() => shared.validatePollVote('0'), /at least one option/);
  assert.deepEqual(shared.validateGroupInput({ name: ' SS2 Science ', description: ' x ', joinPolicy: 'approval' }), { name: 'SS2 Science', description: 'x', joinPolicy: 'approval' });
  assert.throws(() => shared.validateGroupInput({ name: 'A' }), /between 2 and 40/);
  assert.throws(() => shared.validateGroupInput({ name: 'SS2', joinPolicy: 'invite' }), /Invalid join policy/);
  assert.deepEqual(shared.validateMentionGroups(['11111111-1111-1111-1111-111111111111', '11111111-1111-1111-1111-111111111111', 'bad']), ['11111111-1111-1111-1111-111111111111']);
  assert.equal(shared.toCommunityError({ code: 'SB005' }).status, 403);
  assert.equal(shared.toCommunityError({ code: 'SB006' }).status, 429);
  assert.equal(shared.toCommunityError({ code: 'SB007' }).status, 409);
});

test('messages highlight people, @everyone and @group mentions from the message row', () => {
  const tokens = shared.tokenizeMessageContent(
    'Hi @Bayo Other and @SS2 Science — @everyone please read. Not a mention: @nobody',
    [{ user_id: 'u1', name: 'Bayo Other' }],
    { everyone: true, groups: [{ id: 'g1', name: 'SS2 Science' }] },
  );
  const kinds = tokens.map((t) => (t.type === 'mention' ? `${t.type}:${t.scope || 'user'}:${t.value}` : t.type));
  assert.deepEqual(kinds, [
    'text', 'mention:user:@Bayo Other', 'text', 'mention:group:@SS2 Science', 'text', 'mention:everyone:@everyone', 'text',
  ]);
  // Without the mass-mention flags the same words are plain text: nobody can fake an @everyone highlight.
  const plain = shared.tokenizeMessageContent('@everyone @SS2 Science', [], {});
  assert.equal(plain.every((t) => t.type === 'text'), true);
});

test('notification links land on the message: the thread for replies, the channel for top-level posts', () => {
  const community = { slug: 'mathematics' };
  assert.equal(notifications.messageUrl(community, { id: 99, reply_to_id: 50 }, 'questions'), '/community/mathematics/t/50?m=99');
  assert.equal(notifications.messageUrl(community, { id: 7 }, 'questions'), '/community/mathematics/c/questions?m=7');
  assert.equal(notifications.messageUrl(community, { id: 7 }), '/community/mathematics/c/general?m=7');
});

test('mention notifications say who mentioned you; @everyone and @group create one queued job with the right audience', async () => {
  const inserted = [];
  const admin = {
    from: () => ({ select: () => ({ eq: () => ({ eq: () => ({ in: async () => ({ data: [] }) }) }) }), insert: async (rows) => { inserted.push(...rows); return {}; } }),
    rpc: async (name, args) => { calls.push({ name, args }); return { data: 'job-1' }; },
  };
  const calls = [];
  const message = { id: 99, content: 'Lab moved to Friday', author_name: 'Tutor Tunde', channel_id: 'c' };
  const community = { id: 'c1', slug: 'mathematics', name: 'Mathematics' };
  await notifications.notifyMessageTargets({ admin, userIds: ['u1', 'u2'], mentionUserIds: ['u2'], message, community, dedupeKey: 'community-message:99', channelSlug: 'questions' });
  assert.equal(inserted.find((r) => r.user_id === 'u1').title, 'Tutor Tunde replied in Mathematics');
  assert.equal(inserted.find((r) => r.user_id === 'u2').title, 'Tutor Tunde mentioned you in Mathematics');
  assert.equal(inserted[0].action_url, '/community/mathematics/c/questions?m=99');

  const everyone = await notifications.createMentionJob({ admin, communityId: 'c1', message, community, channelSlug: 'questions', scope: 'everyone' });
  assert.equal(everyone, 'job-1');
  const job = calls[0];
  assert.equal(job.name, 'community_notification_job_create');
  assert.equal(job.args.p_kind, 'mention');
  assert.equal(job.args.p_payload.type, 'COMMUNITY_MENTION');
  assert.equal(job.args.p_payload.notify_filter, 'everyone');
  assert.equal(job.args.p_payload.title, 'Tutor Tunde mentioned everyone in Mathematics');
  assert.equal(job.args.p_payload.action_url, '/community/mathematics/c/questions?m=99');

  await notifications.createMentionJob({ admin, communityId: 'c1', message, community, channelSlug: 'questions', scope: { id: 'g-1', name: 'SS2 Science' } });
  assert.equal(calls[1].args.p_payload.notify_filter, 'group:g-1');
  assert.equal(calls[1].args.p_payload.title, 'Tutor Tunde mentioned SS2 Science in Mathematics');
  assert.notEqual(calls[1].args.p_payload.dedupe_key, job.args.p_payload.dedupe_key, 'each audience gets its own dedupe key');
});

test('sendMessage forwards mass-mention flags; poll and group wrappers pass typed arguments', async () => {
  const seen = [];
  const db = { rpc: async (name, args) => { seen.push({ name, args }); return { ok: true }; } };
  await service.sendMessage(db, { channelId: C, content: 'Hello @everyone', mentionAll: true, mentionGroupIds: [G] });
  assert.equal(seen[0].name, 'community_send_message');
  assert.equal(seen[0].args.p_mention_all, true);
  assert.deepEqual(seen[0].args.p_mention_group_ids, [G]);
  await service.createPoll(db, C, { question: 'Best topic?', options: ['A', 'B'], maxChoices: 1 });
  assert.equal(seen[1].name, 'community_poll_create');
  assert.deepEqual(seen[1].args.p_options, ['A', 'B']);
  await service.votePoll(db, C, [1]);
  assert.deepEqual(seen[2].args.p_option_ids, [1]);
  await service.setPollStatus(db, C, 'closed');
  assert.equal(seen[3].args.p_status, 'closed');
  await service.joinMentionGroup(db, G);
  assert.equal(seen[4].name, 'community_mention_group_join');
  await service.createMentionGroup(db, C, { name: 'SS2', joinPolicy: 'open' });
  assert.equal(seen[5].name, 'community_mention_group_create');
  assert.equal(seen[5].args.p_join_policy, 'open');
  // Input errors are thrown before any database call is made.
  assert.throws(() => service.votePoll(db, C, []), /at least one option/);
  assert.equal(seen.length, 6, 'no RPC was made for the invalid vote');
});

// ---------------------------------------------------------------------------
// Service wrappers added with the read-receipts and poll catch-up work
// ---------------------------------------------------------------------------
test('setPollStatus validates the status instead of silently reopening', async () => {
  const db = fakeDb({ rpcResults: { community_poll_set_status: { poll: {} } } });
  await expectCommunityError(() => service.setPollStatus(db, '11111111-1111-1111-1111-111111111111', 'reopened'), 400, 'invalid_status');
  await expectCommunityError(() => service.setPollStatus(db, '11111111-1111-1111-1111-111111111111', undefined), 400, 'invalid_status');
  assert.equal(db.calls.length, 0, 'invalid statuses never reach the database');
  await service.setPollStatus(db, '11111111-1111-1111-1111-111111111111', 'closed');
  assert.deepEqual(db.calls[0].args, { p_poll_id: '11111111-1111-1111-1111-111111111111', p_status: 'closed' });
});

test('pollStates caps and filters the requested ids', async () => {
  const db = fakeDb({ rpcResults: { community_poll_states: [] } });
  const id = '11111111-1111-1111-1111-111111111111';
  await service.pollStates(db, [id, 'nope', 42, ...Array.from({ length: 30 }, () => id)]);
  assert.equal(db.calls[0].args.p_poll_ids.length, 25, 'at most 25 poll states per call');
  await service.pollStates(db, []);
  assert.equal(db.calls.length, 1, 'empty requests stay client-side');
});

test('recordMessageViews and messageViewers forward clean arguments', async () => {
  const db = fakeDb({ rpcResults: { community_message_record_views: 2, community_message_viewers: { viewer_count: 2 } } });
  const recorded = await service.recordMessageViews(db, [7, '8', 9.5, 0, -3, 10]);
  assert.equal(recorded, 2);
  assert.deepEqual(db.calls[0].args.p_message_ids, [7, 8, 10], 'only positive integer ids survive (numeric strings coerce)');
  assert.equal(await service.recordMessageViews(db, []), 0);
  assert.equal(await service.recordMessageViews(db, 'nope'), 0);
  assert.equal(db.calls.length, 1, 'nothing to record means no call');
  const viewers = await service.messageViewers(db, '77');
  assert.equal(viewers.viewer_count, 2);
  assert.deepEqual(db.calls[1].args, { p_message_id: 77 });
  await expectCommunityError(() => service.messageViewers(db, 'not-an-id'), 400, 'invalid_id');
});
