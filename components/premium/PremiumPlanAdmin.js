'use client';

import { useEffect, useState } from 'react';

const blank = { slug: '', name: '', amount_kobo: 200000, duration_days: 30, active: true, position: 0 };

export default function PremiumPlanAdmin() {
  const [plans, setPlans] = useState([]);
  const [analytics, setAnalytics] = useState(null);
  const [form, setForm] = useState(blank);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  async function load() {
    const response = await fetch('/api/admin/premium/plans', { cache: 'no-store' });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Could not load plans.');
    setPlans(data.plans || []);
    const metricsResponse = await fetch('/api/admin/premium/analytics', { cache: 'no-store' });
    if (metricsResponse.ok) setAnalytics(await metricsResponse.json());
  }

  useEffect(() => { load().catch((error) => setMessage(error.message)); }, []);

  async function save(event) {
    event.preventDefault();
    setBusy(true);
    setMessage('');
    try {
      const response = await fetch('/api/admin/premium/plans', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not save plan.');
      setMessage('Plan saved.');
      setForm(blank);
      await load();
    } catch (error) {
      setMessage(error.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto max-w-5xl px-4 py-10">
      <h1 className="text-3xl font-black text-slate-900">Premium plan management</h1>
      <p className="mt-2 text-sm text-slate-600">Set the price and duration shown on the public Premium page. Amounts are entered in naira.</p>
      {analytics ? <section className="mt-6 grid gap-3 sm:grid-cols-4">{[["Successful payments", analytics.total_payments], ["Gross revenue", "₦" + Number(analytics.gross_revenue_naira).toLocaleString("en-NG")], ["Active students", analytics.active_students], ["Expired plans", analytics.expired_students]].map(([label, value]) => <article key={label} className="rounded-xl border border-slate-200 bg-white p-4"><p className="text-xs font-semibold text-slate-500">{label}</p><p className="mt-2 text-2xl font-black text-slate-900">{value}</p></article>)}</section> : null}
      <form onSubmit={save} className="mt-7 grid gap-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:grid-cols-2">
        <label className="text-sm font-semibold">Plan slug<input required value={form.slug} onChange={(e) => setForm({ ...form, slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-') })} placeholder="monthly" className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2" /></label>
        <label className="text-sm font-semibold">Display name<input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Monthly Premium Class" className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2" /></label>
        <label className="text-sm font-semibold">Price (₦)<input required type="number" min="100" step="1" value={Number(form.amount_kobo) / 100} onChange={(e) => setForm({ ...form, amount_kobo: Math.round(Number(e.target.value) * 100) })} className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2" /></label>
        <label className="text-sm font-semibold">Duration (days)<input required type="number" min="1" max="366" value={form.duration_days} onChange={(e) => setForm({ ...form, duration_days: Number(e.target.value) })} className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2" /></label>
        <label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} /> Available for purchase</label>
        <button disabled={busy} className="rounded-xl bg-brand-blue px-5 py-3 font-bold text-white disabled:opacity-60">{busy ? 'Saving…' : 'Save plan'}</button>
      </form>
      {message ? <p role="status" className="mt-4 rounded-xl bg-blue-50 p-3 text-sm text-blue-900">{message}</p> : null}
      <section className="mt-9">
        <h2 className="text-xl font-extrabold">Configured plans</h2>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {plans.map((plan) => <article key={plan.slug} className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="flex items-start justify-between gap-3"><div><h3 className="font-bold">{plan.name}</h3><p className="text-xs text-slate-500">{plan.slug}</p></div><span className={plan.active ? 'rounded-full bg-emerald-100 px-2 py-1 text-xs font-bold text-emerald-700' : 'rounded-full bg-slate-100 px-2 py-1 text-xs font-bold text-slate-600'}>{plan.active ? 'Active' : 'Hidden'}</span></div>
            <p className="mt-3 text-lg font-black">₦{(Number(plan.amount_kobo) / 100).toLocaleString('en-NG')}</p><p className="text-sm text-slate-500">{plan.duration_days} days</p>
            <button type="button" onClick={() => setForm({ ...plan })} className="mt-3 rounded-lg border border-slate-300 px-3 py-2 text-sm font-bold">Edit plan</button>
          </article>)}
        </div>
      </section>
    </main>
  );
}
