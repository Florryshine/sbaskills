import { NextResponse } from 'next/server';
import { requireAdminApi } from '@/lib/require-admin-api';
import { createAdminClient } from '@/lib/supabase-admin';

export const dynamic = 'force-dynamic';

export async function GET() {
  const guard = await requireAdminApi();
  if (guard.response) return guard.response;
  const admin = createAdminClient();
  const { data, error } = await admin.rpc('premium_admin_analytics');
  if (error) {
    console.error('[premium-analytics]', error);
    return NextResponse.json({ error: 'Could not load Premium analytics.' }, { status: 500 });
  }
  const row = Array.isArray(data) ? data[0] : data;
  return NextResponse.json({
    total_payments: Number(row?.total_payments || 0),
    gross_revenue_naira: Number(row?.gross_revenue_kobo || 0) / 100,
    active_students: Number(row?.active_students || 0),
    expired_students: Number(row?.expired_students || 0),
  });
}
