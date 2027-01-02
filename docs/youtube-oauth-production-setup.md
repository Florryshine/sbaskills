# Shiney Brain Academy — YouTube OAuth production setup

This integration uses a server-side Google OAuth 2.0 web application flow. Do not use a service account for the normal SBA YouTube channel.

## Required Google Cloud configuration

1. Open the Google Cloud project that owns the OAuth client used by the SBA Vercel project.
2. Enable **YouTube Data API v3**.
3. Under **Google Auth Platform → Audience**, check the publishing status.
   - For an external app left in **Testing**, Google expires user authorizations and offline refresh tokens after **7 days** for YouTube scopes.
   - Move the app to **In production** to avoid this seven-day testing expiry. This may still show an unverified-app warning until Google completes any required verification for the requested scopes.
4. Under **Google Auth Platform → Clients**, use a **Web application** OAuth client.
5. Add this exact **Authorized redirect URI** (no trailing slash):
   `https://shineybrainacademy.com.ng/api/auth/youtube/callback`
6. Keep the OAuth client ID and client secret in Vercel server-side environment variables only:
   - `YOUTUBE_CLIENT_ID`
   - `YOUTUBE_CLIENT_SECRET`
   - `YOUTUBE_REDIRECT_URI` = the exact URI above

The redirect URI must match character-for-character, including scheme, hostname, path, and trailing slash. This is a server-side web flow; a JavaScript origin is not required for this callback.

## Reconnect the SBA channel

1. Sign in as an SBA administrator on `https://shineybrainacademy.com.ng` (not a Vercel preview or deployment alias).
2. Open **Admin → Channels** and select **Connect YouTube**.
3. Sign in with the Google account that manages the existing Shiney Brain Academy YouTube channel.
4. Approve the requested YouTube upload and read-only permissions.
5. Return to Admin → Channels. The connection should show **YouTube authorization verified** and **Active**.

The callback checks the channel ID before replacing the saved connection. If it reports a different channel, stop and choose the Google account/Brand Account that manages the existing SBA channel; do not delete the existing channel record to bypass the check.

## If Google does not return a refresh token

Open [Google Account third-party connections](https://myaccount.google.com/permissions), revoke the Shiney Brain Academy app authorization, then repeat the connection flow with consent. The application requests offline access and explicit consent.

## What to verify after reconnecting

- The saved YouTube channel ID is unchanged.
- The channel is active and has a refresh token.
- The token refresh succeeds after the short-lived access token expires.
- A queued video publishes successfully and receives a YouTube video URL.
- Only jobs failed specifically because of the expired/revoked authorization are automatically re-queued.

Google documents the seven-day Testing restriction and refresh-token behavior in [OAuth 2.0 refresh token expiration](https://developers.google.com/identity/protocols/oauth2#expiration) and [Manage App Audience](https://support.google.com/cloud/answer/15549945).
