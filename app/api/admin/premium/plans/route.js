import { NextResponse } from 'next/server';
import { requireAdminApi } from '@/lib/require-admin-api';
import { createAdminClient } from '@/lib/supabase-admin';

export const dynamic = 'force-dynamic';

export async function GET() {
  const guard = await requireAdminApi();
  if (guard.response) return guard.response;
  const admin = createAdminClient();
  const { data, error } = await admin.from('premium_plans').select('*').order('position');
  if (error) return NextResponse.json({ error: 'Could not load Premium plans.' }, { status: 500 });
  return NextResponse.json({ plans: data || [] });
}

export async function PATCH(request) {
  const guard = await requireAdminApi();
  if (guard.response) return guard.response;
  const body = await request.json().catch(() => ({}));
  const slug = String(body.slug || '').trim();
  const name = String(body.name || '').trim();
  const amountKobo = Number(body.amount_kobo);
  const durationDays = Number(body.duration_days);
  if (!/^[a-z0-9-]{2,40}$/.test(slug) || name.length < 2 || name.length > 80 ||
      !Number.isInteger(amountKobo) || amountKobo < 10000 || amountKobo > 100000000 ||
      !Number.isInteger(durationDays) || durationDays < 1 || durationDays > 366) {
    return NextResponse.json({ error: 'Enter a valid plan name, amount and duration.' }, { status: 400 });
  }
  const admin = createAdminClient();
  const { data, error } = await admin.from('premium_plans').upsert({
    slug, name, amount_kobo: amountKobo, duration_days: durationDays,
    active: body.active !== false, position: Number.isInteger(Number(body.position)) ? Number(body.position) : 0,
    updated_at: new Date().toISOString(),
  }).select().single();
  if (error) return NextResponse.json({ error: 'Could not save the Premium plan.' }, { status: 500 });
  return NextResponse.json({ plan: data });
}
