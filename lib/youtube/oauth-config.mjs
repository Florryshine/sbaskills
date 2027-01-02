// Shared validation for the server-side YouTube OAuth web flow.
export function getYouTubeOAuthConfig(env = process.env) {
  const clientId = env.YOUTUBE_CLIENT_ID;
  const clientSecret = env.YOUTUBE_CLIENT_SECRET;
  const redirectUri = env.YOUTUBE_REDIRECT_URI;

  if (!clientId || !clientSecret || !redirectUri) {
    throw new Error('YouTube OAuth is not configured. Set YOUTUBE_CLIENT_ID, YOUTUBE_CLIENT_SECRET, and YOUTUBE_REDIRECT_URI.');
  }

  let callbackUrl;
  try {
    callbackUrl = new URL(redirectUri);
  } catch {
    throw new Error('YOUTUBE_REDIRECT_URI must be a valid HTTPS callback URL.');
  }

  if (
    callbackUrl.protocol !== 'https:' ||
    callbackUrl.pathname !== '/api/auth/youtube/callback' ||
    callbackUrl.search ||
    callbackUrl.hash
  ) {
    throw new Error('YOUTUBE_REDIRECT_URI must be the HTTPS /api/auth/youtube/callback URL.');
  }

  return { clientId, clientSecret, redirectUri, callbackUrl };
}

export function buildYouTubeChannelsUrl(redirectUri, params = {}) {
  const callbackUrl = new URL(redirectUri);
  const target = new URL('/admin/channels', callbackUrl.origin);
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') {
      target.searchParams.set(key, String(value));
    }
  }
  return target;
}

export function normalizeYouTubeRefreshCredentials(credentials, existingRefreshToken) {
  if (!credentials?.access_token) {
    throw new Error('Google did not return an access token while refreshing YouTube authorization.');
  }
  const expiryDate = credentials.expiry_date
    ? new Date(credentials.expiry_date)
    : new Date(Date.now() + (Number(credentials.expires_in) || 3600) * 1000);
  if (Number.isNaN(expiryDate.getTime())) {
    throw new Error('Google returned an invalid YouTube access-token expiry.');
  }
  return {
    access_token: credentials.access_token,
    refresh_token: credentials.refresh_token || existingRefreshToken || null,
    token_expires_at: expiryDate.toISOString(),
  };
}
