// Authentication helpers for community API routes. Mirrors the existing
// requireAdminApi() pattern in lib/require-admin-api.js.
import { NextResponse } from 'next/server';
import { createRouteHandlerClient } from '@/lib/supabase-server';
import { isCommunityStaff } from './shared.js';

/**
 * Require a signed-in user. Returns `{ response }` when the request must be
 * rejected, otherwise `{ user, profile, supabase }`.
 */
export async function requireCommunityUser() {
  const supabase = createRouteHandlerClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) {
    return { response: NextResponse.json({ error: 'Sign in to use the community.' }, { status: 401 }) };
  }
  const { data: profile } = await supabase.from('profiles').select('id, role, full_name, avatar_url').eq('id', user.id).maybeSingle();
  if (!profile) {
    return { response: NextResponse.json({ error: 'Complete your profile to use the community.' }, { status: 403 }) };
  }
  return { user, profile, supabase };
}

/** Require a tutor or administrator (can host live sessions, moderate, post announcements). */
export async function requireCommunityStaff() {
  const result = await requireCommunityUser();
  if (result.response) return result;
  if (!isCommunityStaff(result.profile.role)) {
    return { response: NextResponse.json({ error: 'Only tutors and administrators can do that.' }, { status: 403 }) };
  }
  return result;
}

/** Service-role client (bypasses RLS). Only for trusted server-side fan-out. */
export function adminClient() {
  // Imported lazily so tests can stub it without pulling env validation.
  const { createAdminClient } = require('@/lib/supabase-admin');
  return createAdminClient();
}
