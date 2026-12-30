import { NextResponse } from 'next/server';
import { requireAdminApi } from '@/lib/require-admin-api';
import { createAdminClient } from '@/lib/supabase-admin';

export const dynamic = 'force-dynamic';

// GET /api/admin/landing/orders?q=&product=
// Lists playbook sales recorded by /api/landing/verify, newest first.
export async function GET(request) {
  const { response } = await requireAdminApi();
  if (response) return response;

  const { searchParams } = new URL(request.url);
  const q = (searchParams.get('q') || '').trim().toLowerCase();
  const product = (searchParams.get('product') || '').trim();
  const limit = Math.min(Math.max(Number(searchParams.get('limit')) || 200, 1), 1000);

  const admin = createAdminClient();
  let query = admin
    .from('landing_orders')
    .select('id, reference, product_slug, product_name, amount_naira, base_price_naira, coupon_code, email, customer_name, status, paid_at')
    .order('paid_at', { ascending: false })
    .limit(limit);
  if (product) query = query.eq('product_slug', product);
  if (q) query = query.or(`email.ilike.%${q}%,customer_name.ilike.%${q}%,reference.ilike.%${q}%`);

  const { data, error } = await query;
  if (error) {
    // The table ships with the 20261230 security-hardening migration.
    if (/relation .* does not exist/i.test(error.message || '')) {
      return NextResponse.json({ orders: [], totals: null, notice: 'landing_orders table is not created yet — apply supabase/migrations/20261230120000_security_hardening.sql.' });
    }
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const orders = data || [];
  const totals = {
    count: orders.length,
    revenue_naira: orders.reduce((sum, o) => sum + Number(o.amount_naira || 0), 0),
    by_product: orders.reduce((acc, o) => {
      acc[o.product_slug] = acc[o.product_slug] || { count: 0, revenue_naira: 0 };
      acc[o.product_slug].count += 1;
      acc[o.product_slug].revenue_naira += Number(o.amount_naira || 0);
      return acc;
    }, {}),
  };
  return NextResponse.json({ orders, totals });
}
