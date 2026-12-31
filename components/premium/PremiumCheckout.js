'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';

const naira = (kobo) => new Intl.NumberFormat('en-NG', { style: 'currency', currency: 'NGN', maximumFractionDigits: 0 }).format(Number(kobo || 0) / 100);

export default function PremiumCheckout() {
  const [plans, setPlans] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    fetch('/api/premium/plans', { cache: 'no-store' })
      .then(async (response) => {
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error || 'Plans could not be loaded.');
        if (active) setPlans(payload.plans || []);
      })
      .catch((err) => { if (active) setError(err.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  async function checkout(planSlug) {
    setBusy(planSlug);
    setError('');
    try {
      const response = await fetch('/api/premium/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ planSlug }),
      });
      const payload = await response.json();
      if (response.status === 401) {
        window.location.href = '/login?next=%2Fpremium';
        return;
      }
      if (!response.ok || !payload.authorization_url) throw new Error(payload.error || 'Checkout could not start.');
      window.location.assign(payload.authorization_url);
    } catch (err) {
      setError(err.message || 'Checkout could not start. Please try again.');
      setBusy('');
    }
  }

  return (
    <div className="mt-7">
      {loading ? <p className="text-sm text-blue-100">Loading available plans…</p> : null}
      {!loading && plans.length === 0 ? <p className="text-sm text-blue-100">Premium checkout is temporarily unavailable. Please try again shortly.</p> : null}
      <div className="mx-auto grid max-w-2xl gap-3 sm:grid-cols-2">
        {plans.map((plan) => (
          <article key={plan.slug} className="rounded-2xl border border-white/20 bg-white/10 p-5 text-left">
            <p className="text-sm font-bold text-blue-100">{plan.name}</p>
            <p className="mt-2 text-3xl font-black text-white">{naira(plan.amount_kobo)}</p>
            <p className="mt-1 text-xs text-blue-100">{plan.duration_days} days of access</p>
            <button type="button" disabled={Boolean(busy)} onClick={() => checkout(plan.slug)}
              className="mt-5 w-full rounded-full bg-brand-yellow px-5 py-3 text-sm font-extrabold text-brand-dark disabled:cursor-wait disabled:opacity-60">
              {busy === plan.slug ? 'Connecting to Paystack…' : 'Join Premium'}
            </button>
          </article>
        ))}
      </div>
      {error ? <p role="alert" className="mx-auto mt-4 max-w-xl rounded-xl bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">{error}</p> : null}
      <p className="mt-5 text-xs text-blue-200">You will be redirected to Paystack’s secure checkout. Premium access is activated only after the payment is verified.</p>
      <p className="mt-4 text-sm text-blue-100">Need an account? <Link className="font-bold text-brand-yellow underline" href="/register?next=%2Fpremium">Create one here</Link>. Already registered? <Link className="font-bold text-brand-yellow underline" href="/login?next=%2Fpremium">Sign in</Link>.</p>
    </div>
  );
}
