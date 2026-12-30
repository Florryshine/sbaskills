'use client';

import { useState, Suspense } from 'react';
import { supabase } from '@/lib/supabase-client';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';

function RegisterForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const refCode = searchParams.get('ref');
  const [loading, setLoading] = useState(false);
  const [needsEmailConfirmation, setNeedsEmailConfirmation] = useState(false);
  const [form, setForm] = useState({
    email: '',
    password: '',
    full_name: '',
    phone: '',
    date_of_birth: '',
  });

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);

    const { data: authData, error: authError } = await supabase.auth.signUp({
      email: form.email,
      password: form.password,
      options: {
        data: {
          full_name: form.full_name,
          phone: form.phone,
          date_of_birth: form.date_of_birth || null,
        },
      },
    });

    if (authError) {
      alert('Sign up failed: ' + authError.message);
      setLoading(false);
      return;
    }

    // When Supabase requires email confirmation there is a user but no session
    // yet. Nothing can be written on the student's behalf in that state, and
    // sending them to /onboarding used to bounce them to /login with no
    // explanation. Tell them what to do instead.
    if (authData.user && !authData.session) {
      setNeedsEmailConfirmation(true);
      setLoading(false);
      return;
    }

    if (authData.user) {
      // Generate referral code
      const code = 'SBA' + Math.random().toString(36).substring(2, 8).toUpperCase();

      // ?ref=CODE is resolved to the referrer's id and stored. Points are NOT
      // awarded here — see completeActivity() in gamification.js, which pays out
      // only once this student finishes their first real activity.
      let referredBy = null;
      if (refCode) {
        const { data: referrer } = await supabase
          .from('profiles')
          .select('id')
          .eq('referral_code', refCode)
          .maybeSingle();
        if (referrer && referrer.id !== authData.user.id) {
          referredBy = referrer.id;
        }
      }

      // Each column is written on its own so that one optional column missing
      // from the live schema can never block the others (PostgREST rejects a
      // whole UPDATE when any listed column is unknown).
      const profileWrites = [
        { full_name: form.full_name, phone: form.phone },
        { date_of_birth: form.date_of_birth || null },
        { referral_code: code, referred_by: referredBy },
        { onboarding_completed: false },
      ];
      for (const patch of profileWrites) {
        const { error } = await supabase.from('profiles').update(patch).eq('id', authData.user.id);
        if (error) console.warn('Registration profile write skipped:', Object.keys(patch).join(','), error.message);
      }

      // Create onboarding steps
      const steps = ['exam', 'subjects', 'level', 'goal'];
      for (const step of steps) {
        const { error } = await supabase.from('onboarding_steps').insert({
          user_id: authData.user.id,
          step: step,
          completed: false,
        });
        if (error) console.warn('Registration onboarding step skipped:', step, error.message);
      }
    }

    setLoading(false);
    router.push('/onboarding');
  };

  if (needsEmailConfirmation) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center p-4">
        <div className="bg-white rounded-2xl shadow-lg max-w-md w-full p-8 text-center">
          <div className="text-5xl mb-4">📬</div>
          <h1 className="text-2xl font-bold text-gray-900 mb-2">Check your email</h1>
          <p className="text-gray-600 text-sm mb-6">
            We sent a confirmation link to <span className="font-semibold text-gray-900">{form.email}</span>.
            Click it to activate your account, then log in to start learning.
          </p>
          <p className="text-gray-500 text-xs mb-6">Didn’t get it? Check your spam folder, or wait a minute and try again.</p>
          <Link href="/login" className="inline-block w-full bg-blue-600 hover:bg-blue-700 text-white font-semibold py-3 rounded-lg">
            Go to login
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50 flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl shadow-lg max-w-md w-full p-8">
        <h1 className="text-2xl font-bold text-center text-gray-900 mb-2">
          🎓 Join Shiney Brain Academy
        </h1>
        <p className="text-center text-gray-500 text-sm mb-6">
          Start your journey to academic excellence
        </p>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-sm font-medium mb-1">Full Name *</label>
            <input
              type="text"
              required
              className="w-full border rounded-xl px-4 py-2 focus:ring-2 focus:ring-blue-400"
              value={form.full_name}
              onChange={(e) => setForm({ ...form, full_name: e.target.value })}
              placeholder="e.g. Esther Okafor"
            />
          </div>
          <div>
            <label className="block text-sm font-medium mb-1">Email *</label>
            <input
              type="email"
              required
              className="w-full border rounded-xl px-4 py-2 focus:ring-2 focus:ring-blue-400"
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
              placeholder="esther@email.com"
            />
          </div>
          <div>
            <label className="block text-sm font-medium mb-1">Phone Number *</label>
            <input
              type="tel"
              required
              className="w-full border rounded-xl px-4 py-2 focus:ring-2 focus:ring-blue-400"
              value={form.phone}
              onChange={(e) => setForm({ ...form, phone: e.target.value })}
              placeholder="08123456789"
            />
          </div>
          <div>
            <label className="block text-sm font-medium mb-1">Password *</label>
            <input
              type="password"
              required
              className="w-full border rounded-xl px-4 py-2 focus:ring-2 focus:ring-blue-400"
              value={form.password}
              onChange={(e) => setForm({ ...form, password: e.target.value })}
              placeholder="Min 6 characters"
              minLength={6}
            />
          </div>

          <div>
            <label className="block text-sm font-medium mb-1">
              Date of Birth <span className="text-gray-400">(optional)</span>
            </label>
            <input
              type="date"
              className="w-full border rounded-xl px-4 py-2 focus:ring-2 focus:ring-blue-400"
              value={form.date_of_birth}
              onChange={(e) => setForm({ ...form, date_of_birth: e.target.value })}
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full bg-blue-600 text-white py-3 rounded-xl font-bold hover:bg-blue-700 transition disabled:opacity-50"
          >
            {loading ? 'Creating account...' : '🚀 Create Account'}
          </button>
        </form>

        <p className="text-center text-sm text-gray-500 mt-4">
          Already have an account? <Link href="/login" className="text-blue-600 hover:underline">Log in</Link>
        </p>
      </div>
    </div>
  );
}

export default function RegisterPage() {
  return (
    <Suspense fallback={<div className="min-h-screen flex items-center justify-center">Loading...</div>}>
      <RegisterForm />
    </Suspense>
  );
}