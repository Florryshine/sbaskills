'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';

export default function PremiumConfirmation({ reference }) {
  const [state, setState] = useState({ status: 'checking', message: 'Confirming your payment securely with Paystack…' });

  useEffect(() => {
    if (!reference) {
      setState({ status: 'error', message: 'The payment reference is missing. Open this page from your Paystack return link.' });
      return;
    }
    let active = true;
    fetch(`/api/premium/verify?reference=${encodeURIComponent(reference)}`, { cache: 'no-store' })
      .then(async (response) => {
        const payload = await response.json();
        if (!response.ok || !payload.success) throw new Error(payload.error || 'Payment has not been confirmed yet.');
        if (active) setState({ status: 'success', message: 'Your payment is confirmed. Your Premium Class access is now active.', expiresAt: payload.expires_at });
      })
      .catch((error) => { if (active) setState({ status: 'error', message: error.message }); });
    return () => { active = false; };
  }, [reference]);

  return (
    <main className="flex min-h-[70vh] items-center justify-center bg-slate-50 px-4 py-16">
      <section className="w-full max-w-xl rounded-3xl border border-slate-200 bg-white p-8 text-center shadow-lg">
        <div className="text-5xl" aria-hidden="true">{state.status === 'success' ? '🎉' : state.status === 'checking' ? '⏳' : 'ℹ️'}</div>
        <h1 className="mt-5 text-2xl font-black text-slate-900">{state.status === 'success' ? 'Welcome to SBA Premium!' : state.status === 'checking' ? 'Confirming payment' : 'Payment confirmation'}</h1>
        <p role="status" className="mt-3 text-sm leading-6 text-slate-600">{state.message}</p>
        {state.expiresAt ? <p className="mt-3 text-xs text-slate-500">Access valid until {new Date(state.expiresAt).toLocaleString('en-NG')}.</p> : null}
        {state.status === 'success' ? <Link href="/community/premium-class" className="mt-7 inline-flex rounded-full bg-brand-blue px-7 py-3 font-bold text-white">Enter Premium Community</Link> : null}
        {state.status === 'error' ? <div className="mt-6 flex flex-col justify-center gap-3 sm:flex-row"><button onClick={() => window.location.reload()} className="rounded-full bg-brand-blue px-6 py-3 font-bold text-white">Check again</button><Link href="/premium" className="rounded-full border border-slate-300 px-6 py-3 font-bold text-slate-700">Back to Premium</Link></div> : null}
      </section>
    </main>
  );
}
