'use client';

// CBT setup screen: choose a subject combination and start a full,
// UTME-structured computer-based exam.
//
// Students can pick a preset (science / arts / social science) or build a
// custom combination (English + up to three other subjects). The setup shows
// live bank capacity per subject so nobody is surprised by a shortened
// section — and the bank is never padded with invented questions.

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import {
  JAMB_SUBJECTS,
  PRESET_COMBINATIONS,
  buildExamPlan,
  combinationLabel,
  examDurationSeconds,
  formatClock,
  isEnglish,
  mapSubjectsToBank,
  subjectQuota,
  validateCombination,
} from '@/lib/jamb-exam';

export default function CBTSetup({ onStart }) {
  const [user, setUser] = useState(null);
  const [bankCounts, setBankCounts] = useState(null);
  const [selected, setSelected] = useState(['English', 'Biology', 'Chemistry', 'Physics']);
  const [showCustom, setShowCustom] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const { createBrowserClient } = await import('@/lib/supabase');
        const supabase = createBrowserClient();
        const { data: auth } = await supabase.auth.getUser();
        if (!auth.user) {
          window.location.href = `/login?next=${encodeURIComponent('/jamb/cbt')}`;
          return;
        }
        if (cancelled) return;
        setUser(auth.user);

        // Default the selection to the student's saved UTME subjects when available.
        const { data: profile } = await supabase
          .from('profiles')
          .select('utme_subjects')
          .eq('id', auth.user.id)
          .maybeSingle();
        const saved = profile?.utme_subjects;
        if (Array.isArray(saved) && saved.filter(Boolean).length >= 2) {
          const englishFirst = [
            ...saved.filter((s) => isEnglish(s)),
            ...saved.filter((s) => !isEnglish(s)),
          ];
          setSelected(englishFirst.slice(0, 4));
        }

        const { data: subjectRows, error } = await supabase
          .from('past_questions')
          .select('subject')
          .eq('exam_type', 'JAMB')
          .limit(5000);
        if (error) throw error;
        const counts = {};
        for (const row of subjectRows || []) {
          const name = String(row.subject || '').trim();
          if (name) counts[name] = (counts[name] || 0) + 1;
        }
        if (!cancelled) {
          setBankCounts(counts);
          setLoading(false);
        }
      } catch (error) {
        if (!cancelled) {
          setLoadError('Could not load the question bank. Please refresh the page.');
          setLoading(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const bankSubjects = useMemo(() => Object.keys(bankCounts || {}).sort(), [bankCounts]);
  const resolvedSelection = useMemo(() => mapSubjectsToBank(selected, bankSubjects), [selected, bankSubjects]);
  const plan = useMemo(
    () => (bankCounts ? buildExamPlan(resolvedSelection, bankCounts) : null),
    [bankCounts, resolvedSelection]
  );
  const validation = useMemo(() => validateCombination(selected), [selected]);
  const duration = plan?.canStart ? examDurationSeconds(plan.totalQuestions) : 0;

  const toggleSubject = (name) => {
    setSelected((prev) => {
      if (isEnglish(name)) return prev; // English is always locked in
      if (prev.includes(name)) return prev.filter((s) => s !== name);
      const withoutEnglish = prev.filter((s) => !isEnglish(s));
      if (withoutEnglish.length >= 3) return prev; // English + 3 others max
      return ['English', ...withoutEnglish, name];
    });
  };

  const usePreset = (preset) => {
    setSelected(preset.subjects);
    setShowCustom(false);
  };

  const availableFor = (name) => {
    if (!bankCounts) return null;
    const resolved = mapSubjectsToBank([name], bankSubjects)[0];
    return bankCounts[resolved] || 0;
  };

  return (
    <>
      <Navbar />
      <main className="min-h-screen bg-slate-50 pb-16">
        <div className="mx-auto max-w-5xl px-4 pt-8">
          <Link href="/jamb" className="text-sm font-bold text-brand-blue hover:underline">
            ← Back to JAMB
          </Link>

          <header className="mt-5 rounded-3xl bg-brand-blue p-6 text-white sm:p-8">
            <p className="text-xs font-extrabold uppercase tracking-[0.2em] text-brand-yellow">
              JAMB • FULL CBT EXAM
            </p>
            <h1 className="mt-2 text-3xl font-black sm:text-4xl">Practise like it's exam day.</h1>
            <p className="mt-3 max-w-2xl text-sm leading-6 text-blue-100 sm:text-base">
              Choose your four UTME subjects and sit a full computer-based exam: 60 English questions plus 40 per subject,
              timed at 40 seconds per question — the same structure and pace as the real JAMB CBT.
            </p>
          </header>

          {loading && (
            <p className="mt-8 animate-pulse text-center font-bold text-brand-blue">Loading the question bank…</p>
          )}
          {loadError && (
            <p className="mt-8 rounded-2xl border border-red-200 bg-red-50 p-4 text-center text-sm font-bold text-red-700">
              {loadError}
            </p>
          )}

          {!loading && !loadError && (
            <>
              {/* Presets */}
              <section className="mt-8">
                <h2 className="text-lg font-black text-brand-blue">Popular combinations</h2>
                <p className="mt-1 text-sm text-slate-500">
                  Science, Arts and Social Science presets. Your exact combination is fully supported below.
                </p>
                <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {PRESET_COMBINATIONS.map((preset) => {
                    const resolved = mapSubjectsToBank(preset.subjects, bankSubjects);
                    const presetPlan = buildExamPlan(resolved, bankCounts || {});
                    const missing = presetPlan.sections.filter((s) => s.included === 0).map((s) => s.subject);
                    return (
                      <button
                        key={preset.key}
                        onClick={() => usePreset(preset)}
                        className={`rounded-2xl border p-4 text-left transition hover:border-brand-blue hover:shadow-sm ${
                          combinationLabel(selected) === combinationLabel(preset.subjects)
                            ? 'border-brand-blue bg-blue-50 ring-1 ring-brand-blue'
                            : 'border-slate-200 bg-white'
                        }`}
                      >
                        <p className="text-xs font-extrabold uppercase tracking-wider text-brand-yellow">
                          {preset.stream === 'arts' ? 'ARTS' : preset.stream === 'social' ? 'SOCIAL SCIENCE' : 'SCIENCE'}
                        </p>
                        <p className="mt-1 font-extrabold text-slate-900">{preset.label}</p>
                        <p className="mt-1 text-xs leading-5 text-slate-500">{preset.description}</p>
                        {presetPlan.canStart ? (
                          <p className="mt-2 text-xs font-bold text-blue-700">
                            {presetPlan.totalQuestions} questions ready
                            {presetPlan.fullStructure ? ' · full UTME structure' : ''}
                          </p>
                        ) : (
                          <p className="mt-2 text-xs font-bold text-slate-400">
                            Waiting for questions{missing.length ? ` (${missing.join(', ')})` : ''}
                          </p>
                        )}
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* Custom combination */}
              <section className="mt-8 rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <h2 className="text-lg font-black text-brand-blue">Your exact combination</h2>
                    <p className="mt-1 text-sm text-slate-500">
                      English is compulsory. Add up to three of your other UTME subjects.
                    </p>
                  </div>
                  <button
                    onClick={() => setShowCustom((prev) => !prev)}
                    className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-extrabold text-slate-600"
                  >
                    {showCustom ? 'Close' : 'Change subjects'}
                  </button>
                </div>

                {showCustom && (
                  <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
                    {JAMB_SUBJECTS.filter((s) => isEnglish(s.name) || !selected.includes(s.name)).map((subject) => {
                      const isSelected = selected.includes(subject.name);
                      const available = availableFor(subject.name);
                      const locked = isEnglish(subject.name);
                      return (
                        <button
                          key={subject.name}
                          onClick={() => toggleSubject(subject.name)}
                          disabled={locked}
                          className={`rounded-2xl border px-3 py-3 text-left text-sm font-bold transition ${
                            locked
                              ? 'border-brand-blue bg-blue-50 text-brand-blue'
                              : isSelected
                                ? 'border-brand-blue bg-blue-50 text-brand-blue'
                                : 'border-slate-200 bg-white text-slate-700 hover:border-brand-blue'
                          }`}
                        >
                          {subject.name}
                          <span className="mt-0.5 block text-[10px] font-bold text-slate-400">
                            {available === null ? '' : available > 0 ? `${available} questions in bank` : 'no questions yet'}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}

                {/* Selection summary */}
                <div className="mt-5 rounded-2xl bg-slate-50 p-4">
                  <p className="text-xs font-extrabold uppercase tracking-wider text-slate-400">
                    Your exam paper
                  </p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {resolvedSelection.map((name) => {
                      const available = bankCounts?.[name] || 0;
                      const quota = subjectQuota(name);
                      return (
                        <span
                          key={name}
                          className={`rounded-full px-3 py-1.5 text-xs font-extrabold ${
                            available > 0 ? 'bg-blue-100 text-blue-800' : 'bg-slate-200 text-slate-500'
                          }`}
                        >
                          {name} · {Math.min(quota, available) || 0}/{quota}
                        </span>
                      );
                    })}
                  </div>

                  {plan && (
                    <>
                      {plan.warnings.length > 0 && (
                        <ul className="mt-3 space-y-1 text-xs leading-5 text-amber-800">
                          {plan.warnings.map((warning) => (
                            <li key={warning}>⚠ {warning}</li>
                          ))}
                        </ul>
                      )}
                      {!validation.ok && (
                        <ul className="mt-3 space-y-1 text-xs font-bold text-red-700">
                          {validation.issues.map((issue) => (
                            <li key={issue}>• {issue}</li>
                          ))}
                        </ul>
                      )}
                      {plan.canStart && validation.ok && (
                        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                          <p className="text-sm font-bold text-slate-700">
                            {plan.totalQuestions} questions · {formatClock(duration)} ·{' '}
                            {plan.fullStructure ? 'full UTME structure' : 'shortened to match the bank'}
                          </p>
                          <button
                            onClick={() => onStart({ subjects: selected, title: `CBT: ${combinationLabel(selected)}` })}
                            className="rounded-xl bg-brand-yellow px-6 py-3 text-sm font-extrabold text-brand-dark shadow-sm hover:opacity-90"
                          >
                            Start exam →
                          </button>
                        </div>
                      )}
                      {plan.canStart && !validation.ok && (
                        <p className="mt-4 text-xs font-bold text-slate-500">
                          Fix the combination above to start (English + up to three subjects).
                        </p>
                      )}
                    </>
                  )}
                </div>
              </section>

              <p className="mt-6 text-center text-xs leading-5 text-slate-400">
                Questions are drawn live from the SBA past-question bank. Authentic JAMB past questions keep their year
                label; questions without a year are SBA practice questions. Shortfalls are never padded with invented
                questions.
              </p>
            </>
          )}
        </div>
      </main>
      <Footer />
    </>
  );
}
