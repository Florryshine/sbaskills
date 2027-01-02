import test from 'node:test';
import assert from 'node:assert/strict';
import { buildYouTubeChannelsUrl, getYouTubeOAuthConfig, normalizeYouTubeRefreshCredentials } from '../lib/youtube/oauth-config.mjs';

const validEnv = {
  YOUTUBE_CLIENT_ID: 'client-id',
  YOUTUBE_CLIENT_SECRET: 'client-secret',
  YOUTUBE_REDIRECT_URI: 'https://shineybrainacademy.com.ng/api/auth/youtube/callback',
};

test('requires all server-side OAuth credentials', () => {
  assert.throws(() => getYouTubeOAuthConfig({}), /not configured/i);
});

test('rejects non-HTTPS and non-callback redirect URLs', () => {
  assert.throws(() => getYouTubeOAuthConfig({ ...validEnv, YOUTUBE_REDIRECT_URI: 'http://shineybrainacademy.com.ng/api/auth/youtube/callback' }), /HTTPS/i);
  assert.throws(() => getYouTubeOAuthConfig({ ...validEnv, YOUTUBE_REDIRECT_URI: 'https://shineybrainacademy.com.ng/admin/channels' }), /callback URL/i);
});

test('returns the exact configured callback URL without rewriting it', () => {
  const config = getYouTubeOAuthConfig(validEnv);
  assert.equal(config.redirectUri, validEnv.YOUTUBE_REDIRECT_URI);
  assert.equal(config.callbackUrl.origin, 'https://shineybrainacademy.com.ng');
});

test('always sends OAuth notices to the callback host, not a stale deployment alias', () => {
  const url = buildYouTubeChannelsUrl(validEnv.YOUTUBE_REDIRECT_URI, { success: 'youtube', error: 'consent denied' });
  assert.equal(url.origin, 'https://shineybrainacademy.com.ng');
  assert.equal(url.pathname, '/admin/channels');
  assert.equal(url.searchParams.get('success'), 'youtube');
  assert.equal(url.searchParams.get('error'), 'consent denied');
});

test('preserves the existing refresh token when Google omits a rotated token', () => {
  const refreshed = normalizeYouTubeRefreshCredentials(
    { access_token: 'new-access-token', expiry_date: Date.now() + 3600000 },
    'existing-refresh-token'
  );
  assert.equal(refreshed.access_token, 'new-access-token');
  assert.equal(refreshed.refresh_token, 'existing-refresh-token');
  assert.ok(Date.parse(refreshed.token_expires_at) > Date.now());
});

test('persists a newly rotated refresh token when Google returns one', () => {
  const refreshed = normalizeYouTubeRefreshCredentials(
    { access_token: 'new-access-token', refresh_token: 'rotated-refresh-token', expires_in: 3600 },
    'old-refresh-token'
  );
  assert.equal(refreshed.refresh_token, 'rotated-refresh-token');
});

test('rejects a refresh response without an access token', () => {
  assert.throws(() => normalizeYouTubeRefreshCredentials({}, 'existing-refresh-token'), /no access token/i);
});
