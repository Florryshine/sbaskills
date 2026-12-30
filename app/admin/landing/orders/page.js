'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';

const naira = (n) => `₦${Number(n || 0).toLocaleString('en-NG')}`;

export default function AdminLandingOrdersPage() {
  const [orders, setOrders] = useState([]);
  const [totals, setTotals] = useState(null);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [q, setQ] = useState('');
  const [product, setProduct] = useState('');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams();
      if (q.trim()) params.set('q', q.trim());
      if (product) params.set('product', product);
      const res = await fetch(`/api/admin/landing/orders?${params.toString()}`, { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not load orders.');
      setOrders(data.orders || []);
      setTotals(data.totals || null);
      setNotice(data.notice || '');
    } catch (e) {
      setError(e.message || 'Could not load orders.');
    } finally {
      setLoading(false);
    }
  }, [q, product]);

  useEffect(() => { load(); }, [load]);

  const products = useMemo(() => (totals?.by_product ? Object.entries(totals.by_product) : []), [totals]);

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 sm:p-6">
      <header className="rounded-3xl bg-gradient-to-r from-slate-950 via-blue-950 to-slate-900 p-6 text-white sm:p-8">
        <p className="text-xs font-black uppercase tracking-[.25em] text-yellow-300">Sales</p>
        <h1 className="mt-2 text-3xl font-black sm:text-4xl">Playbook Orders</h1>
        <p className="mt-2 max-w-2xl text-sm text-slate-300">
          Every confirmed Paystack payment for the JAMB and AI playbooks, recorded automatically when the buyer returns from checkout.
          Refunds and disputes still need to be checked in Paystack.
        </p>
      </header>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search email, name or reference…"
          className="w-full rounded-xl border border-slate-700 bg-slate-900 px-4 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
        />
        <select
          value={product}
          onChange={(e) => setProduct(e.target.value)}
          className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2.5 text-sm text-slate-100 focus:border-blue-500 focus:outline-none"
        >
          <option value="">All products</option>
          <option value="jamb-playbook">JAMB Playbook</option>
          <option value="ai-playbook">AI Playbook</option>
        </select>
        <button onClick={load} className="rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-500">
          {loading ? 'Loading…' : 'Refresh'}
        </button>
      </div>

      {notice && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 text-sm text-amber-200">{notice}</div>
      )}
      {error && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-4 text-sm text-rose-200">{error}</div>
      )}

      {totals && (
        <div className="grid gap-4 sm:grid-cols-3">
          <div className="rounded-2xl border border-slate-800 bg-slate-900 p-5">
            <p className="text-xs font-bold uppercase tracking-wider text-slate-400">Orders listed</p>
            <p className="mt-1 text-3xl font-black text-slate-100">{totals.count}</p>
          </div>
          <div className="rounded-2xl border border-slate-800 bg-slate-900 p-5">
            <p className="text-xs font-bold uppercase tracking-wider text-slate-400">Revenue listed</p>
            <p className="mt-1 text-3xl font-black text-emerald-300">{naira(totals.revenue_naira)}</p>
          </div>
          <div className="rounded-2xl border border-slate-800 bg-slate-900 p-5">
            <p className="text-xs font-bold uppercase tracking-wider text-slate-400">By product</p>
            <ul className="mt-1 space-y-0.5 text-sm text-slate-200">
              {products.map(([slug, v]) => (
                <li key={slug}><span className="font-semibold">{slug}</span>: {v.count} · {naira(v.revenue_naira)}</li>
              ))}
              {products.length === 0 && <li className="text-slate-500">No sales yet.</li>}
            </ul>
          </div>
        </div>
      )}

      <div className="overflow-x-auto rounded-2xl border border-slate-800 bg-slate-900">
        <table className="min-w-full divide-y divide-slate-800 text-sm">
          <thead className="bg-slate-950/60 text-left text-xs font-bold uppercase tracking-wider text-slate-400">
            <tr>
              <th className="px-4 py-3">Date</th>
              <th className="px-4 py-3">Customer</th>
              <th className="px-4 py-3">Product</th>
              <th className="px-4 py-3">Amount</th>
              <th className="px-4 py-3">Coupon</th>
              <th className="px-4 py-3">Reference</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800">
            {orders.map((o) => (
              <tr key={o.id} className="hover:bg-slate-800/40">
                <td className="px-4 py-3 whitespace-nowrap text-slate-300">{o.paid_at ? new Date(o.paid_at).toLocaleString('en-NG', { dateStyle: 'medium', timeStyle: 'short' }) : '—'}</td>
                <td className="px-4 py-3">
                  <div className="font-semibold text-slate-100">{o.customer_name || '—'}</div>
                  <div className="text-xs text-slate-400">{o.email}</div>
                </td>
                <td className="px-4 py-3 text-slate-200">{o.product_name || o.product_slug}</td>
                <td className="px-4 py-3 font-bold text-emerald-300">{naira(o.amount_naira)}</td>
                <td className="px-4 py-3 text-slate-300">{o.coupon_code || '—'}</td>
                <td className="px-4 py-3 font-mono text-xs text-slate-400">{o.reference}</td>
              </tr>
            ))}
            {!loading && orders.length === 0 && !error && (
              <tr><td colSpan={6} className="px-4 py-10 text-center text-slate-500">No orders match. Sales appear here automatically after a buyer completes Paystack checkout.</td></tr>
            )}
          </tbody>
        </table>
      </div>

      <p className="text-xs text-slate-500">
        Refunds and chargebacks are not synced.{' '}
        <Link href="/admin/landing/coupons" className="text-blue-400 hover:underline">Manage coupons</Link>
      </p>
    </div>
  );
}
