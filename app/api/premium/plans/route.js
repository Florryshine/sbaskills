import { NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase-admin';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const admin = createAdminClient();
    const { data, error } = await admin.from('premium_plans')
      .select('slug, name, amount_kobo, duration_days, position')
      .eq('active', true).order('position', { ascending: true });
    if (error) throw error;
    return NextResponse.json({ plans: data || [] }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('[premium-plans]', error);
    return NextResponse.json({ error: 'Premium plans are temporarily unavailable.' }, { status: 500 });
  }
}
