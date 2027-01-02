// app/api/auth/youtube/callback/route.js
import { NextResponse } from 'next/server';
import { google } from 'googleapis';
import { createAdminClient } from '@/lib/supabase-admin';
import { requireAdminApi } from '@/lib/require-admin-api';
import { buildYouTubeChannelsUrl, getYouTubeOAuthConfig } from '@/lib/youtube/oauth-config.mjs';

export async function GET(req) {
  // A valid state cookie alone is not sufficient: without this guard, any
  // visitor could authorize their own channel and overwrite SBA's Main row.
  const { response } = await requireAdminApi();
  if (response) return response;

  let config;
  try {
    config = getYouTubeOAuthConfig();
  } catch (error) {
    const fallback = new URL('/admin/channels', req.nextUrl.origin);
    fallback.searchParams.set('error', error.message);
    return NextResponse.redirect(fallback);
  }

  const { clientId, clientSecret, redirectUri } = config;
  const redirectToChannels = (params) => {
    const res = NextResponse.redirect(buildYouTubeChannelsUrl(redirectUri, params));
    res.cookies.delete('youtube_oauth_state');
    return res;
  };

  const code = req.nextUrl.searchParams.get('code');
  const state = req.nextUrl.searchParams.get('state');
  const oauthError = req.nextUrl.searchParams.get('error');

  if (oauthError) {
    return redirectToChannels({ error: `Google authorization was not completed: ${oauthError}` });
  }
  if (!code) {
    return redirectToChannels({ error: 'Google did not return an authorization code. Please reconnect YouTube.' });
  }

  const savedState = req.cookies.get('youtube_oauth_state')?.value;
  if (!state || !savedState || state !== savedState) {
    return redirectToChannels({ error: 'YouTube authorization state expired or did not match. Restart Connect YouTube from Admin → Channels.' });
  }

  const client = new google.auth.OAuth2(clientId, clientSecret, redirectUri);
  let tokens;
  try {
    ({ tokens } = await client.getToken(code));
  } catch (error) {
    console.error('YouTube OAuth token exchange failed:', error.response?.data?.error || error.message);
    return redirectToChannels({ error: 'Google could not exchange the authorization code. Check the OAuth client and exact redirect URI, then try again.' });
  }

  if (!tokens.refresh_token) {
    return redirectToChannels({
      error: 'Google did not issue a refresh token. Revoke Shiney Brain Academy under https://myaccount.google.com/permissions, then reconnect and approve access again.',
    });
  }

  if (!tokens.access_token) {
    return redirectToChannels({ error: 'Google returned no access token. Please reconnect YouTube.' });
  }

  client.setCredentials(tokens);
  const youtube = google.youtube({ version: 'v3', auth: client });

  // Verify that this Google account actually exposes a YouTube channel before
  // replacing the existing SBA connection.
  let channel;
  try {
    const { data } = await youtube.channels.list({ part: ['snippet'], mine: true });
    channel = data.items?.[0] || null;
  } catch (error) {
    console.error('YouTube channel verification failed:', error.response?.data?.error || error.message);
    return redirectToChannels({ error: 'Google authorization succeeded, but SBA could not verify a YouTube channel. Confirm the selected Google account owns or manages the SBA channel.' });
  }

  if (!channel?.id) {
    return redirectToChannels({ error: 'The selected Google account has no accessible YouTube channel. Choose the Google account that manages Shiney Brain Academy.' });
  }

  const supabase = createAdminClient();
  const { data: existing, error: existingError } = await supabase
    .from('social_channels_v2')
    .select('id, account_id, metadata')
    .eq('platform', 'youtube')
    .eq('label', 'Main')
    .maybeSingle();

  if (existingError) {
    console.error('Could not inspect existing YouTube channel:', existingError.message);
    return redirectToChannels({ error: 'SBA could not verify the existing YouTube connection. No credentials were changed.' });
  }

  // Prevent accidentally connecting a personal/secondary channel over the
  // known SBA channel. A deliberate channel switch should be a separate admin action.
  if (existing?.account_id && existing.account_id !== channel.id) {
    return redirectToChannels({
      error: `The selected Google account opened a different YouTube channel (${channel.snippet?.title || channel.id}). SBA's saved channel was not replaced. Switch to the Google account that manages the existing SBA channel.`,
    });
  }

  const expiryDate = tokens.expiry_date
    ? new Date(tokens.expiry_date)
    : new Date(Date.now() + (Number(tokens.expires_in) || 3600) * 1000);
  if (Number.isNaN(expiryDate.getTime())) {
    return redirectToChannels({ error: 'Google returned an invalid token expiry. Please reconnect YouTube.' });
  }

  const { data: dbData, error: dbError } = await supabase
    .from('social_channels_v2')
    .upsert(
      {
        platform: 'youtube',
        label: 'Main',
        account_id: channel.id,
        access_token: tokens.access_token,
        refresh_token: tokens.refresh_token,
        token_expires_at: expiryDate.toISOString(),
        metadata: {
          ...(existing?.metadata || {}),
          channel_title: channel.snippet?.title || null,
          auth_status: 'connected',
          auth_error: null,
        },
        is_active: true,
      },
      { onConflict: 'platform,label' }
    )
    .select('id')
    .single();

  if (dbError) {
    console.error('Could not save YouTube OAuth credentials:', dbError.message);
    return redirectToChannels({ error: 'Google authorized the channel, but SBA could not save the connection. Contact the administrator.' });
  }

  // Restore only jobs stopped by the expired/revoked YouTube authorization.
  const { error: resumeError } = await supabase
    .from('publish_jobs')
    .update({ status: 'queued', attempt_count: 0, last_error: null })
    .eq('channel_id', dbData.id)
    .eq('status', 'failed')
    .ilike('last_error', '%YouTube authorization expired or was revoked%');

  if (resumeError) {
    console.error('YouTube reconnected, but failed jobs could not be re-queued:', resumeError.message);
  }

  return redirectToChannels({ success: 'youtube' });
}
