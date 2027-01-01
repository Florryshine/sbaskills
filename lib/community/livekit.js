// LiveKit provider for SBA live audio rooms.
//
// Tokens: listeners join with canPublish=false (microphone off by default);
// hosts (tutors/admins) join with microphone publish rights. When a host
// approves a raised hand, the API route flips that participant's publish
// permission through the RoomService API — the client never decides this.
//
// Self-hosted LiveKit (single Go binary) or LiveKit Cloud both work: set
// LIVEKIT_URL, LIVEKIT_API_KEY and LIVEKIT_API_SECRET. Recording additionally
// needs the Egress service plus S3-compatible storage (R2) credentials.
import { createHash } from 'node:crypto';
import { CommunityError } from './shared.js';

let sdkPromise = null;
async function loadSdk() {
  if (!sdkPromise) sdkPromise = import('livekit-server-sdk');
  return sdkPromise;
}

export function livekitConfig(env = process.env) {
  return {
    url: env.LIVEKIT_URL,
    apiKey: env.LIVEKIT_API_KEY,
    apiSecret: env.LIVEKIT_API_SECRET,
    recordingBucket: env.LIVEKIT_RECORDING_BUCKET,
    recordingAccessKey: env.LIVEKIT_RECORDING_ACCESS_KEY,
    recordingSecretKey: env.LIVEKIT_RECORDING_SECRET_KEY,
    recordingEndpoint: env.LIVEKIT_RECORDING_ENDPOINT,
    recordingPublicBaseUrl: env.LIVEKIT_RECORDING_PUBLIC_BASE_URL,
  };
}

export function isLivekitConfigured(env = process.env) {
  const c = livekitConfig(env);
  return Boolean(c.url && c.apiKey && c.apiSecret);
}

export function isRecordingConfigured(env = process.env) {
  const c = livekitConfig(env);
  return Boolean(c.recordingBucket && c.recordingAccessKey && c.recordingSecretKey);
}

export function requireLivekit(env = process.env) {
  if (!isLivekitConfigured(env)) {
    throw new CommunityError(503, 'live_not_configured', 'Live audio is not configured on this deployment.');
  }
  return livekitConfig(env);
}

/** Stable, unique LiveKit identity for an SBA user (<= 36 chars, url-safe). */
export function liveIdentity(userId) {
  return 'sba_' + String(userId || '').replace(/-/g, '');
}

/** Token request → join grants. Pure function (unit-tested). */
export function buildJoinGrants({ roomName, isHost, identity, name, metadata }) {
  if (isHost) {
    return {
      identity,
      name,
      metadata,
      grant: {
        roomJoin: true,
        room: roomName,
        canPublish: true,
        canPublishSources: ['microphone'],
        canSubscribe: true,
        canPublishData: true,
        canUpdateOwnMetadata: true,
      },
    };
  }
  return {
    identity,
    name,
    metadata,
    grant: {
      roomJoin: true,
      room: roomName,
      canPublish: false, // listeners never auto-broadcast; the host flips this on approval
      canSubscribe: true,
      canPublishData: true,
      canUpdateOwnMetadata: false,
    },
  };
}

export async function mintJoinToken({ roomName, isHost, user, profile, env = process.env }) {
  const config = requireLivekit(env);
  const { AccessToken } = await loadSdk();
  const identity = liveIdentity(user.id);
  const token = new AccessToken(config.apiKey, config.apiSecret, {
    identity,
    name: String(profile.full_name || 'Member').slice(0, 60),
    metadata: JSON.stringify({ sbaUserId: user.id, sbaRole: profile.role, host: Boolean(isHost) }),
  });
  const { TrackSource } = await loadSdk();
  const grant = buildJoinGrants({ roomName, isHost, identity }).grant;
  if (grant.canPublishSources) grant.canPublishSources = [TrackSource.MICROPHONE];
  token.addGrant(grant);
  // Deliberately NO roomConfig here: the token must never auto-create a room
  // (that would bypass the session's listener cap). `ensureRoom` creates every
  // room server-side, with the cap, before a token is issued.
  return token.toJwt();
}

export async function getRoomService(env = process.env) {
  const config = requireLivekit(env);
  const { RoomServiceClient } = await loadSdk();
  return new RoomServiceClient(config.url, config.apiKey, config.apiSecret);
}

export async function getEgressClient(env = process.env) {
  const config = requireLivekit(env);
  const { EgressClient } = await loadSdk();
  return new EgressClient(config.url, config.apiKey, config.apiSecret);
}

/** Create the room with limits (idempotent on LiveKit: joining auto-creates). */
export async function ensureRoom(session, env = process.env) {
  const service = await getRoomService(env);
  try {
    return await service.createRoom({
      name: session.room_name,
      maxParticipants: (session.listener_cap || 200) + (session.max_speakers || 6) + 5,
      emptyTimeout: 300,
      departureTimeout: 60,
    });
  } catch (error) {
    if (/already exists/i.test(String(error?.message || ''))) return { name: session.room_name };
    throw error;
  }
}

/** Grant or revoke microphone publishing for one participant (host action). */
export async function setSpeakerPermission(session, userId, allowed, env = process.env) {
  const service = await getRoomService(env);
  const identity = liveIdentity(userId);
  const { TrackSource } = await loadSdk();
  try {
    return await service.updateParticipant(session.room_name, identity, {
      permission: {
        canPublish: Boolean(allowed),
        canPublishSources: allowed ? [TrackSource.MICROPHONE] : [],
        canSubscribe: true,
        canPublishData: true,
        canUpdateOwnMetadata: false,
      },
    });
  } catch (error) {
    // The student may not have joined the media room yet; that is fine — the
    // approval is stored in Postgres and the client asks again when it joins.
    if (/not found/i.test(String(error?.message || ''))) return null;
    throw error;
  }
}

export async function removeParticipant(session, userId, env = process.env) {
  const service = await getRoomService(env);
  await service.removeParticipant(session.room_name, liveIdentity(userId));
}

export async function startRecording(session, env = process.env) {
  if (!isRecordingConfigured(env)) {
    throw new CommunityError(503, 'recording_not_configured', 'Recording storage is not configured on this deployment.');
  }
  const config = livekitConfig(env);
  const egress = await getEgressClient(env);
  const { EncodedFileType } = await loadSdk();
  const filepath = `community-live/${session.id}/recording.mp4`;
  const info = await egress.startRoomCompositeEgress(
    session.room_name,
    {
      file: {
        fileType: EncodedFileType.MP4,
        filepath,
        disableManifest: true,
        output: {
          case: 's3',
          value: {
            accessKey: config.recordingAccessKey,
            secret: config.recordingSecretKey,
            bucket: config.recordingBucket,
            region: 'auto',
            endpoint: config.recordingEndpoint || undefined,
            forcePathStyle: true,
          },
        },
      },
    },
    { audioOnly: true }
  );
  return { egressId: info.egressId, filepath };
}

export async function stopRecording(session, env = process.env) {
  if (!session.egress_id) return;
  const egress = await getEgressClient(env);
  await egress.stopEgress(session.egress_id);
}

/** Verify the JWT LiveKit signs every webhook with; returns parsed claims. */
export async function verifyWebhook(authorization, env = process.env) {
  const config = requireLivekit(env);
  const { TokenVerifier } = await loadSdk();
  const token = String(authorization || '').replace(/^Bearer\s+/i, '');
  if (!token) throw new CommunityError(401, 'invalid_webhook', 'Missing webhook signature.');
  try {
    return await new TokenVerifier(config.apiKey, config.apiSecret).verify(token);
    // eslint-disable-next-line no-unused-vars
  } catch (error) {
    throw new CommunityError(401, 'invalid_webhook', 'Invalid webhook signature.');
  }
}

/**
 * Full webhook admission check. Join tokens are signed with the same API key
 * and secret, so signature verification alone proves nothing: the caller must
 * hold recording/admin grants, and the token's sha256 claim must commit to the
 * exact raw body (a captured token cannot be replayed against another payload).
 */
export async function verifyWebhookEvent(rawBody, authorization, env = process.env) {
  const claims = await verifyWebhook(authorization, env);
  if (!claims?.video?.roomRecord && !claims?.video?.roomAdmin) {
    throw new CommunityError(401, 'invalid_webhook', 'Unexpected webhook issuer.');
  }
  const hash = createHash('sha256').update(String(rawBody)).digest('hex');
  if (claims.sha256 !== hash) {
    throw new CommunityError(401, 'invalid_webhook', 'Webhook body does not match its signature.');
  }
  return claims;
}

/** Mint a webhook-shaped token the way the LiveKit server does (for tests). */
export async function mintWebhookToken({ body, roomName, env = process.env, record = true }) {
  const config = requireLivekit(env);
  const { AccessToken } = await loadSdk();
  const token = new AccessToken(config.apiKey, config.apiSecret);
  token.sha256 = createHash('sha256').update(String(body)).digest('hex');
  token.addGrant({ roomRecord: record, room: roomName });
  return token.toJwt();
}

export function recordingPublicUrl(filepath, env = process.env) {
  const base = String(env.LIVEKIT_RECORDING_PUBLIC_BASE_URL || env.R2_PUBLIC_BASE_URL || '').replace(/\/+$/, '');
  return filepath ? `${base}/${filepath}` : null;
}

/** Map a LiveKit webhook body to an update for community_live_sessions. */
export function webhookUpdate(body, env = process.env) {
  const egress = body?.egress;
  const sessionId = String(egress?.roomName || '').match(/^sba-live-(.+)$/)?.[1] || null;
  if (!sessionId || !egress) return null;
  const file = egress.fileResults?.[0] || egress.file?.results?.[0];
  switch (body.event) {
    case 'egress_started':
      return { sessionId, recording_status: 'recording', egress_id: egress.egressId };
    case 'egress_active':
      return { sessionId, recording_status: 'recording', egress_id: egress.egressId };
    case 'egress_ended':
      return {
        sessionId,
        recording_status: egress.status === 'EGRESS_COMPLETE' || egress.status === 'EGRESS_COMPLETE_NO_RESULTS' ? 'ready' : 'failed',
        recording_url: file?.url || file?.filename || null,
        recording_duration_seconds: Number(file?.duration) || null,
        ended_at: new Date().toISOString(),
      };
    case 'egress_failed':
      return { sessionId, recording_status: 'failed' };
    default:
      return null;
  }
}
