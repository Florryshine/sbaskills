import { NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase-admin';

export const dynamic = 'force-dynamic';

export async function GET(request) {
  const secret = process.env.CRON_SECRET;
  const authorization = request.headers.get('authorization');
  if (!secret || authorization !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 });
  }
  try {
    const admin = createAdminClient();
    const { data, error } = await admin.rpc('premium_expire_memberships', { p_now: new Date().toISOString() });
    if (error) throw error;
    return NextResponse.json({ success: true, expired_memberships: Number(data) || 0 });
  } catch (error) {
    console.error('[premium-expiry]', error);
    return NextResponse.json({ error: 'Premium expiry job failed.' }, { status: 500 });
  }
}
