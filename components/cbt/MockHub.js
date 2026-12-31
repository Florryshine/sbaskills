'use client';

// JAMB mock exam hub.
//
// Shows:
//  - Admin-created mock exams (jamb_mock_exams table). If that table has not
//    been created yet (the 2026-12-31 migration is pending), the page says so
//    honestly instead of pretending the feature is live.
//  - Ready-to-use preset mocks (science / arts / social science) that work
//    with the current question bank — same CBT runner, no new tables needed.
//  - The student's recent mock results from jamb_practice_attempts.

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import { PRESET_COMBINATIONS, buildExamPlan, mapSubjectsToBank } from '@/lib/jamb-exam';

export default function MockHub() {
  const [user, setUser] = useState(null);
  const [bankCounts, setBankCounts] = useState(null);
  const [adminMocks, setAdminMocks] = useState([]);
  const [adminMocksPending, setAdminMocksPending] = useState(false);
  const [attempts, setAttempts] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const { createBrowserClient } = await import('@/lib/supabase');
        const supabase = createBrowserClient();
        const { data: auth } = await supabase.auth.getUser();
        if (cancelled) return;
        setUser(auth.user || null);

        const [{ data: subjectRows }, adminResult, attemptsResult] = await Promise.all([
          supabase.from('past_questions').select('subject').eq('exam_type', 'JAMB').limit(5000),
          supabase
            .from('jamb_mock_exams')
            .select('id, name, description, subjects, duration_minutes')
            .eq('is_published', true)
            .order('created_at', { ascending: false })
            .limit(20),
          auth.user
            ? supabase
                .from('jamb_practice_attempts')
                .select('id, subject, topic, score, total_questions, completed_at, time_taken_seconds, subject_scores')
                .eq('user_id', auth.user.id)
                .eq('mode', 'mock')
                .order('completed_at', { ascending: false })
                .limit(10)
            : Promise.resolve({ data: [] }),
        ]);

        const counts = {};
        for (const row of subjectRows || []) {
          const name = String(row.subject || '').trim();
          if (name) counts[name] = (counts[name] || 0) + 1;
        }

        if (!cancelled) {
          setBankCounts(counts);
          // PGRST205 = relation does not exist → migration still pending.
          if (adminResult.error && /PGRST205|Could not find|does not exist/i.test(adminResult.error.message || '')) {
            setAdminMocksPending(true);
          } else if (!adminResult.error) {
            setAdminMocks(adminResult.data || []);
          }
          setAttempts(attemptsResult.data || []);
          setLoading(false);
        }
      } catch {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const bankSubjects = useMemo(() => Object.keys(bankCounts || {}).sort(), [bankCounts]);

  const presetCards = useMemo(
    () =>
      PRESET_COMBINATIONS.map((preset) => {
        const resolved = mapSubjectsToBank(preset.subjects, bankSubjects);
        const plan = bankCounts ? buildExamPlan(resolved, bankCounts) : null;
        return { preset, plan };
      }),
    [bankCounts, bankSubjects]
  );

  const pct = (score, total) => (total ? Math.round((score / total) * 100) : 0);

  return (
    <>
      <Navbar />
      <main className="min-h-screen bg-slate-50 pb-16">
        <div className="mx-auto max-w-5xl px-4 pt-8">
          <Link href="/jamb" className="text-sm font-bold text-brand-blue hover:underline">
            ← Back to JAMB
          </Link>

          <header className="mt-5 rounded-3xl bg-brand-blue p-6 text-white sm:p-8">
            <p className="text-xs font-extrabold uppercase tracking-[0.2em] text-brand-yellow">JAMB • MOCK EXAMS</p>
            <h1 className="mt-2 text-3xl font-black sm:text-4xl">Full mock exams, marked instantly.</h1>
            <p className="mt-3 max-w-2xl text-sm leading-6 text-blue-100 sm:text-base">
              Each mock is a complete, timed CBT sitting for a full subject combination — question grid, flagging,
              auto-submit and a per-subject score report with explanations. Exactly like the practice you need before
              exam day.
            </p>
          </header>

          {loading && <p className="mt-8 animate-pulse text-center font-bold text-brand-blue">Loading mocks…</p>}

          {!loading && (
            <>
              {/* Admin-created mocks */}
              <section className="mt-9">
                <div className="flex flex-wrap items-end justify-between gap-3">
                  <div>
                    <h2 className="text-lg font-black text-brand-blue">Official SBA mocks</h2>
                    <p className="mt-1 text-sm text-slate-500">
                      Mock exams published by your tutors and admins for the whole class.
                    </p>
                  </div>
                </div>

                {adminMocks.length > 0 ? (
                  <div className="mt-4 grid gap-4 sm:grid-cols-2">
                    {adminMocks.map((mock) => {
                      const resolved = mapSubjectsToBank(mock.subjects || [], bankSubjects);
                      const plan = bankCounts ? buildExamPlan(resolved, bankCounts) : null;
                      const canStart = plan?.canStart;
                      return (
                        <div key={mock.id} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                          <p className="font-extrabold text-slate-900">{mock.name}</p>
                          {mock.description && <p className="mt-1 text-sm text-slate-500">{mock.description}</p>}
                          <p className="mt-2 text-xs font-bold text-blue-700">
                            {(mock.subjects || []).join(' • ')}
                          </p>
                          {plan && !plan.fullStructure && plan.canStart && (
                            <p className="mt-2 text-xs font-bold text-amber-700">
                              {plan.totalQuestions} questions currently available (some sections are shortened).
                            </p>
                          )}
                          {canStart ? (
                            <Link
                              href={`/jamb/cbt?mode=mock&mockId=${mock.id}`}
                              className="mt-4 inline-block rounded-xl bg-brand-yellow px-5 py-2.5 text-sm font-extrabold text-brand-dark"
                            >
                              Start mock →
                            </Link>
                          ) : (
                            <p className="mt-4 text-xs font-bold text-slate-400">Waiting for questions in the bank.</p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                ) : adminMocksPending ? (
                  <div className="mt-4 rounded-2xl border border-dashed border-slate-300 bg-white p-5 text-sm leading-6 text-slate-500">
                    <p className="font-bold text-slate-700">Admin-published mocks are almost ready.</p>
                    <p className="mt-1">
                      The <code className="rounded bg-slate-100 px-1">jamb_mock_exams</code> table arrives with the
                      pending database migration ({' '}
                      <code className="rounded bg-slate-100 px-1">supabase/migrations/20261231…jamb_cbt_and_mocks.sql</code>{' '}
                      ). Until it is applied, use the preset mocks below — they run on the same exam engine.
                    </p>
                  </div>
                ) : (
                  <p className="mt-4 rounded-2xl border border-dashed border-slate-300 bg-white p-5 text-sm text-slate-500">
                    No admin mocks have been published yet. Your tutors can create them from Admin → JAMB Mocks.
                  </p>
                )}
              </section>

              {/* Preset mocks */}
              <section className="mt-10">
                <h2 className="text-lg font-black text-brand-blue">Preset mock exams</h2>
                <p className="mt-1 text-sm text-slate-500">
                  Ready right now for Science, Arts and Social Science combinations.
                </p>
                <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {presetCards.map(({ preset, plan }) => {
                    const missing = plan?.sections.filter((s) => s.included === 0).map((s) => s.subject) || [];
                    return (
                      <div
                        key={preset.key}
                        className={`rounded-2xl border p-5 shadow-sm ${plan?.canStart ? 'border-slate-200 bg-white' : 'border-slate-200 bg-slate-50'}`}
                      >
                        <p className="text-[10px] font-extrabold uppercase tracking-wider text-brand-yellow">
                          {preset.stream === 'arts' ? 'ARTS MOCK' : preset.stream === 'social' ? 'SOCIAL SCIENCE MOCK' : 'SCIENCE MOCK'}
                        </p>
                        <p className="mt-1 font-extrabold text-slate-900">{preset.label}</p>
                        <p className="mt-2 text-xs leading-5 text-slate-500">{preset.description}</p>
                        {plan?.canStart ? (
                          <>
                            <p className="mt-3 text-xs font-bold text-blue-700">
                              {plan.totalQuestions} questions · {plan.fullStructure ? 'full 180-question UTME structure' : 'shortened to match the bank'}
                            </p>
                            <Link
                              href={`/jamb/cbt?mode=mock&preset=${preset.key}`}
                              className="mt-4 inline-block rounded-xl bg-brand-yellow px-5 py-2.5 text-sm font-extrabold text-brand-dark hover:opacity-90"
                            >
                              Start mock →
                            </Link>
                          </>
                        ) : (
                          <p className="mt-3 text-xs font-bold text-slate-400">
                            Waiting for questions{missing.length ? ` (${missing.join(', ')})` : ''}.
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>

              {/* Mock history */}
              {user && (
                <section className="mt-10 rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
                  <h2 className="text-lg font-black text-brand-blue">My mock results</h2>
                  {attempts.length ? (
                    <div className="mt-4 space-y-2">
                      {attempts.map((attempt) => (
                        <div
                          key={attempt.id}
                          className="flex flex-col gap-1 rounded-2xl bg-slate-50 p-4 sm:flex-row sm:items-center sm:justify-between"
                        >
                          <div>
                            <p className="font-extrabold text-slate-800">{attempt.topic || 'JAMB Mock'}</p>
                            <p className="text-xs text-slate-500">
                              {attempt.subject} ·{' '}
                              {attempt.completed_at
                                ? new Date(attempt.completed_at).toLocaleDateString('en-NG', {
                                    day: 'numeric',
                                    month: 'short',
                                    year: 'numeric',
                                  })
                                : '—'}
                            </p>
                          </div>
                          <p className="font-black text-brand-blue">
                            {attempt.score}/{attempt.total_questions} · {pct(attempt.score, attempt.total_questions)}%
                          </p>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="mt-3 text-sm text-slate-500">
                      No mock results yet — sit your first mock above and it will appear here.
                    </p>
                  )}
                </section>
              )}
            </>
          )}
        </div>
      </main>
      <Footer />
    </>
  );
}
