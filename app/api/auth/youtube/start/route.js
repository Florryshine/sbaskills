// app/api/auth/youtube/start/route.js
// The OAuth flow is restricted to SBA admins and always starts on the
// canonical callback host so the state cookie survives Google's round trip.

import { NextResponse } from 'next/server';
import { google } from 'googleapis';
import crypto from 'crypto';
import { requireAdminApi } from '@/lib/require-admin-api';
import { getYouTubeOAuthConfig } from '@/lib/youtube/oauth-config.mjs';

export async function GET(req) {
  const { response } = await requireAdminApi();
  if (response) return response;

  let config;
  try {
    config = getYouTubeOAuthConfig();
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const { clientId, clientSecret, redirectUri, callbackUrl } = config;

  // Do not carry a host-only Supabase session or OAuth state cookie across
  // Vercel aliases. Open the admin page on the canonical host first; the
  // admin then starts OAuth again with the correct host session.
  if (req.nextUrl.origin !== callbackUrl.origin) {
    return NextResponse.redirect(new URL('/admin/channels', callbackUrl.origin));
  }

  const client = new google.auth.OAuth2(clientId, clientSecret, redirectUri);
  const state = crypto.randomUUID();
  const url = client.generateAuthUrl({
    access_type: 'offline',
    prompt: 'consent',
    include_granted_scopes: true,
    scope: [
      'https://www.googleapis.com/auth/youtube.upload',
      'https://www.googleapis.com/auth/youtube.readonly',
    ],
    state,
  });

  const res = NextResponse.redirect(url);
  res.cookies.set('youtube_oauth_state', state, {
    httpOnly: true,
    secure: true,
    sameSite: 'lax',
    maxAge: 600,
    path: '/',
  });
  return res;
}
