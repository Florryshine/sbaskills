import { NextResponse } from 'next/server';
import { requireAdminApi } from '@/lib/require-admin-api';
import { createAdminClient } from '@/lib/supabase-admin';

export const dynamic = 'force-dynamic';

// GET /api/admin/revenue-summary
// One place that knows about every revenue stream. The dashboard used to sum
// course enrolments only (and through the browser client, which RLS limits to
// 1,000 rows and blocks entirely for book sales).
export async function GET() {
  const { response } = await requireAdminApi();
  if (response) return response;

  const admin = createAdminClient();
  const sum = (rows, key) => (rows || []).reduce((s, r) => s + Number(r[key] || 0), 0);

  const [enrollments, books, landing] = await Promise.all([
    admin.from('enrollments').select('amount_paid, payment_type, enrolled_at').eq('status', 'active'),
    admin.from('book_purchases').select('amount_paid, created_at').eq('status', 'active'),
    admin.from('landing_orders').select('amount_naira, product_slug, paid_at').eq('status', 'paid'),
  ]);

  const missing = [];
  if (enrollments.error) missing.push(`enrollments: ${enrollments.error.message}`);
  if (books.error) missing.push(`book_purchases: ${books.error.message}`);
  if (landing.error) missing.push(`landing_orders: ${landing.error.message}`);

  const today = new Date(); today.setHours(0, 0, 0, 0);
  const todayIso = today.toISOString();
  const startOfMonth = new Date(today.getFullYear(), today.getMonth(), 1).toISOString();

  const e = enrollments.data || [], b = books.data || [], l = landing.data || [];
  const paidOnly = (rows) => rows.filter((r) => r.payment_type !== 'free');

  return NextResponse.json({
    courses: { total: sum(paidOnly(e), 'amount_paid'), free_enrolments: e.length - paidOnly(e).length, count: paidOnly(e).length, today: sum(paidOnly(e).filter((r) => r.enrolled_at >= todayIso), 'amount_paid'), month: sum(paidOnly(e).filter((r) => r.enrolled_at >= startOfMonth), 'amount_paid') },
    books: { total: sum(b, 'amount_paid'), count: b.length, today: sum(b.filter((r) => r.created_at >= todayIso), 'amount_paid'), month: sum(b.filter((r) => r.created_at >= startOfMonth), 'amount_paid') },
    playbooks: { total: sum(l, 'amount_naira'), count: l.length, today: sum(l.filter((r) => r.paid_at >= todayIso), 'amount_naira'), month: sum(l.filter((r) => r.paid_at >= startOfMonth), 'amount_naira') },
    grand_total: sum(paidOnly(e), 'amount_paid') + sum(b, 'amount_paid') + sum(l, 'amount_naira'),
    generated_at: new Date().toISOString(),
    warnings: missing,
  });
}
