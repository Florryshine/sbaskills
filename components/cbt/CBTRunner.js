'use client';

// Full JAMB CBT exam runner.
//
// One runner powers both CBT practice (/jamb/cbt) and mock exams
// (/jamb/cbt?mode=mock&...) so there is a single implementation of the exam
// experience: subject sections, timer with auto-submit, question grid
// navigation, flag for review, forward/backward movement, submission,
// scoring, per-subject breakdown and answer review with explanations.
//
// Session safety: the full question set, answers, flags and elapsed time are
// saved to localStorage on every change, so an accidental reload or a phone
// browser refresh restores the exact same exam instead of generating a new
// one.
//
// Attempts are stored in the existing jamb_practice_attempts table (mode
// 'cbt' or 'mock') so the existing progress dashboards, mastery pipeline
// (record_jamb_practice_mastery) and gamification keep working unchanged.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  buildExamPlan,
  combinationLabel,
  computeExamResults,
  examDurationSeconds,
  fetchExamQuestions,
  formatClock,
  mapSubjectsToBank,
  subjectQuota,
} from '@/lib/jamb-exam';

function optionLetter(index) {
  return String.fromCharCode(65 + index);
}

function draftKeyFor(mode, mockId, subjects) {
  const suffix =
    mockId ||
    (subjects || [])
      .join('-')
      .toLowerCase()
      .replace(/[^a-z0-9-]/g, '');
  return `sba-cbt-draft-${mode}-${suffix}`;
}

export default function CBTRunner({ mode = 'cbt', mockId = null, mockName = null, subjects = [], title }) {
  const draftKey = draftKeyFor(mode, mockId, subjects);

  const [phase, setPhase] = useState('loading'); // loading | error | exam | submitting | results
  const [loadError, setLoadError] = useState('');
  const [restored, setRestored] = useState(false);
  const [sections, setSections] = useState([]);
  const [examTitle, setExamTitle] = useState(title || 'JAMB CBT Exam');
  const [questions, setQuestions] = useState([]);
  const [durationSeconds, setDurationSeconds] = useState(0);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [answers, setAnswers] = useState({});
  const [flagged, setFlagged] = useState({});
  const [timeLeft, setTimeLeft] = useState(0);
  const [result, setResult] = useState(null);
  const [saveMessage, setSaveMessage] = useState('');
  const [showGrid, setShowGrid] = useState(false);
  const [confirmSubmit, setConfirmSubmit] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);

  const submitGuard = useRef(false);
  const startedAtRef = useRef(null);

  // ---------- Load: resume a saved session or build a fresh exam ----------
  useEffect(() => {
    let cancelled = false;

    async function load() {
      // 1. Try to restore a saved session for this exact exam configuration.
      try {
        const saved = JSON.parse(localStorage.getItem(draftKey) || 'null');
        if (saved?.questions?.length && saved.durationSeconds) {
          setQuestions(saved.questions);
          setDurationSeconds(saved.durationSeconds);
          setAnswers(saved.answers || {});
          setFlagged(saved.flagged || {});
          setCurrentIndex(Math.min(Math.max(0, saved.currentIndex || 0), saved.questions.length - 1));
          setTimeLeft(Math.max(1, saved.timeLeft || saved.durationSeconds));
          setExamTitle(saved.title || title || 'JAMB CBT Exam');
          setSections(saved.sections || []);
          setRestored(true);
          setPhase('exam');
          startedAtRef.current = Date.now() - (saved.durationSeconds - (saved.timeLeft || 0)) * 1000;
          return;
        }
      } catch {
        /* corrupted draft — fall through and build a fresh exam */
      }

      // 2. Fresh exam: fetch a live subject count map, resolve the requested
      //    subjects to the names the bank actually uses, then draw questions.
      const { createBrowserClient } = await import('@/lib/supabase');
      const supabase = createBrowserClient();
      const { data: auth } = await supabase.auth.getUser();
      if (!auth.user) {
        window.location.href = `/login?next=${encodeURIComponent(window.location.pathname + window.location.search)}`;
        return;
      }

      const { data: subjectRows, error: subjectError } = await supabase
        .from('past_questions')
        .select('subject')
        .eq('exam_type', 'JAMB')
        .limit(5000);
      if (subjectError) {
        setLoadError('Could not reach the question bank. Please check your connection and try again.');
        setPhase('error');
        return;
      }

      const bankCounts = {};
      for (const row of subjectRows || []) {
        const name = String(row.subject || '').trim();
        if (name) bankCounts[name] = (bankCounts[name] || 0) + 1;
      }

      const bankSubjects = Object.keys(bankCounts);
      const resolved = mapSubjectsToBank(subjects, bankSubjects);
      const plan = buildExamPlan(resolved, bankCounts);
      if (!plan.canStart) {
        setLoadError(
          'There are not enough questions in the bank for this combination yet. Try a subject that already has questions.'
        );
        setPhase('error');
        return;
      }

      const { questions: fetched, errors } = await fetchExamQuestions(supabase, plan);
      if (!fetched.length) {
        setLoadError(errors?.[0] || 'No questions could be loaded for this exam. Please try again.');
        setPhase('error');
        return;
      }

      // Keep only sections that actually received questions, in quota order.
      const liveSections = plan.sections
        .filter((section) => fetched.some((q) => (q.subject || '').trim() === section.subject))
        .map((section) => ({
          subject: section.subject,
          included: fetched.filter((q) => (q.subject || '').trim() === section.subject).length,
          quota: section.quota,
        }));

      const duration = examDurationSeconds(fetched.length);
      if (cancelled) return;
      setQuestions(fetched);
      setSections(liveSections);
      setDurationSeconds(duration);
      setTimeLeft(duration);
      setAnswers({});
      setFlagged({});
      setCurrentIndex(0);
      startedAtRef.current = Date.now();
      setPhase('exam');
    }

    load();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftKey]);

  // ---------- Derived exam layout ----------
  const orderedQuestions = useMemo(() => {
    const order = new Map((sections.length ? sections.map((s) => s.subject) : []).map((subject, index) => [subject, index]));
    return [...questions].sort((a, b) => {
      const ai = order.get((a.subject || '').trim()) ?? 99;
      const bi = order.get((b.subject || '').trim()) ?? 99;
      return ai === bi ? 0 : ai - bi;
    });
  }, [questions, sections]);

  const subjectList = useMemo(() => {
    const seen = new Set();
    for (const q of orderedQuestions) {
      const key = (q.subject || '').trim() || 'General';
      if (!seen.has(key)) seen.add(key);
    }
    return [...seen];
  }, [orderedQuestions]);

  const indexesBySubject = useMemo(() => {
    const map = new Map(subjectList.map((s) => [s, []]));
    orderedQuestions.forEach((q, index) => {
      const key = (q.subject || '').trim() || 'General';
      (map.get(key) || []).push(index);
    });
    return map;
  }, [orderedQuestions, subjectList]);

  const total = orderedQuestions.length;

  // ---------- Draft persistence (every change) ----------
  useEffect(() => {
    if (phase !== 'exam' || !total) return;
    try {
      localStorage.setItem(
        draftKey,
        JSON.stringify({
          questions: orderedQuestions,
          sections,
          durationSeconds,
          answers,
          flagged,
          currentIndex,
          timeLeft,
          title: examTitle,
        })
      );
    } catch {
      /* storage unavailable — exam continues in memory */
    }
  }, [answers, flagged, currentIndex, timeLeft, phase, draftKey, orderedQuestions, sections, durationSeconds, examTitle, total]);

  // ---------- Countdown with auto-submit ----------
  const handleSubmit = useCallback(
    async (auto = false) => {
      if (submitGuard.current) return;
      submitGuard.current = true;
      setConfirmSubmit(false);
      setConfirmLeave(false);
      setPhase('submitting');

      const elapsedSeconds = startedAtRef.current
        ? Math.min(durationSeconds, Math.round((Date.now() - startedAtRef.current) / 1000))
        : durationSeconds;
      const outcome = computeExamResults(orderedQuestions, answers);
      setResult({ ...outcome, auto, elapsedSeconds });

      try {
        const { createBrowserClient } = await import('@/lib/supabase');
        const supabase = createBrowserClient();
        const { data: auth } = await supabase.auth.getUser();
        if (!auth.user) {
          setSaveMessage('Log in to save this exam to your progress history.');
          setPhase('results');
          return;
        }

        const baseAttempt = {
          user_id: auth.user.id,
          mode,
          subject: combinationLabel(subjectList),
          topic: mockName || null,
          question_ids: orderedQuestions.map((q) => q.id),
          answers,
          score: outcome.correct,
          total_questions: outcome.total,
          weak_topics: outcome.weakTopics,
        };
        const withOptional = {
          ...baseAttempt,
          subject_scores: outcome.bySubject.map((s) => ({ subject: s.subject, correct: s.correct, total: s.total })),
          time_taken_seconds: elapsedSeconds,
        };

        // subject_scores / time_taken_seconds arrive with the 2026-12-31
        // migration. If it has not been applied yet, retry with the base
        // columns so the attempt is never lost.
        let insert = await supabase.from('jamb_practice_attempts').insert(withOptional);
        if (insert.error && /subject_scores|time_taken_seconds|column/i.test(insert.error.message || '')) {
          insert = await supabase.from('jamb_practice_attempts').insert(baseAttempt);
        }
        if (insert.error) {
          setSaveMessage('Your score is shown, but the attempt could not be saved. Please check your connection.');
        } else {
          setSaveMessage('');
          const { error: masteryError } = await supabase.rpc('record_jamb_practice_mastery', {
            p_user_id: auth.user.id,
            p_question_ids: orderedQuestions.map((q) => q.id),
            p_answers: answers,
          });
          if (masteryError) console.error('CBT mastery update error:', masteryError);

          const { addPoints, updateStreak } = await import('@/lib/gamification');
          const { awardEligibleBadges } = await import('@/lib/badges');
          await addPoints(
            auth.user.id,
            10,
            mode === 'mock' ? 'Completed JAMB mock exam' : 'Completed JAMB CBT exam',
            'jamb_practice'
          );
          await updateStreak(auth.user.id);
          awardEligibleBadges(supabase, auth.user.id).catch(() => {});
        }
      } catch (error) {
        console.error('CBT submit error:', error);
        setSaveMessage('Your score is shown, but the attempt could not be saved.');
      }

      try {
        localStorage.removeItem(draftKey);
      } catch {
        /* nothing to clean */
      }
      setPhase('results');
    },
    [answers, draftKey, durationSeconds, mode, mockName, orderedQuestions, subjectList]
  );

  useEffect(() => {
    if (phase !== 'exam') return;
    if (timeLeft <= 0) {
      handleSubmit(true);
      return;
    }
    const timer = setInterval(() => setTimeLeft((prev) => Math.max(0, prev - 1)), 1000);
    return () => clearInterval(timer);
  }, [timeLeft, phase, handleSubmit]);

  // ---------- Interactions ----------
  const goto = useCallback(
    (index) => {
      setCurrentIndex(Math.min(Math.max(0, index), total - 1));
      setShowGrid(false);
    },
    [total]
  );

  const chooseAnswer = useCallback((questionId, letter) => {
    setAnswers((prev) => ({ ...prev, [questionId]: letter }));
  }, []);

  const toggleFlag = useCallback((questionId) => {
    setFlagged((prev) => {
      const next = { ...prev };
      if (next[questionId]) delete next[questionId];
      else next[questionId] = true;
      return next;
    });
  }, []);

  // ---------- Screens ----------
  if (phase === 'loading') {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-50">
        <p className="animate-pulse font-bold text-brand-blue">Preparing your exam…</p>
      </main>
    );
  }

  if (phase === 'error') {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
        <div className="max-w-md rounded-3xl border bg-white p-8 text-center shadow-sm">
          <p className="text-4xl">📭</p>
          <h1 className="mt-3 text-xl font-black text-brand-blue">Exam could not start</h1>
          <p className="mt-2 text-sm text-slate-500">{loadError}</p>
          <Link href="/jamb" className="mt-5 inline-block rounded-xl bg-brand-yellow px-5 py-3 text-sm font-extrabold text-brand-dark">
            Back to JAMB
          </Link>
        </div>
      </main>
    );
  }

  if (phase === 'submitting') {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-50">
        <p className="text-lg font-black text-brand-blue">Marking your exam…</p>
      </main>
    );
  }

  if (phase === 'results' && result) {
    const passed = result.accuracy >= 50;
    return (
      <main className="min-h-screen bg-slate-50 pb-16">
        <div className="mx-auto max-w-3xl px-4 pt-8">
          <div className="rounded-3xl border bg-white p-6 text-center shadow-sm sm:p-8">
            <p className="text-5xl">{passed ? '🎉' : '💪'}</p>
            <p className="mt-4 text-xs font-extrabold uppercase tracking-[0.2em] text-brand-yellow">
              {mode === 'mock' ? 'MOCK EXAM COMPLETE' : 'CBT EXAM COMPLETE'}
            </p>
            <h1 className="mt-2 text-2xl font-black text-brand-blue sm:text-3xl">{examTitle}</h1>
            {result.auto && (
              <p className="mt-3 rounded-xl bg-amber-50 px-3 py-2 text-sm font-bold text-amber-800">
                ⏱ Time ran out — the exam was submitted automatically.
              </p>
            )}
            <p className="mt-5 text-5xl font-black text-brand-blue">
              {result.correct}/{result.total}
            </p>
            <p className="mt-1 text-slate-500">
              {result.accuracy}% overall · {result.unanswered} unanswered · finished in {formatClock(result.elapsedSeconds)}
            </p>
            {saveMessage && (
              <p role="alert" className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
                {saveMessage}
              </p>
            )}
            <div className="mt-6 flex flex-wrap justify-center gap-3">
              <Link href="/jamb/progress" className="rounded-xl bg-brand-yellow px-5 py-3 text-sm font-extrabold text-brand-dark">
                View my progress
              </Link>
              <button
                onClick={() => {
                  try {
                    localStorage.removeItem(draftKey);
                  } catch {}
                  window.location.href = mode === 'mock' ? '/jamb/mock' : '/jamb/cbt';
                }}
                className="rounded-xl border px-5 py-3 text-sm font-extrabold text-brand-blue"
              >
                New exam
              </button>
              <Link href="/jamb" className="rounded-xl border px-5 py-3 text-sm font-extrabold text-brand-blue">
                JAMB home
              </Link>
            </div>
          </div>

          {result.bySubject.length > 0 && (
            <section className="mt-6 rounded-3xl border bg-white p-6 shadow-sm">
              <h2 className="text-lg font-black text-brand-blue">Score by subject</h2>
              <div className="mt-4 space-y-4">
                {result.bySubject.map((section) => {
                  const pct = section.total ? Math.round((section.correct / section.total) * 100) : 0;
                  return (
                    <div key={section.subject}>
                      <div className="flex items-center justify-between text-sm">
                        <p className="font-bold text-slate-800">{section.subject}</p>
                        <p className="font-black text-brand-blue">
                          {section.correct}/{section.total} · {pct}%
                        </p>
                      </div>
                      <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-slate-100">
                        <div
                          className={`h-full ${pct >= 50 ? 'bg-green-500' : 'bg-red-400'}`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
              {result.weakTopics.length > 0 && (
                <div className="mt-6 rounded-2xl bg-red-50 p-4">
                  <p className="font-extrabold text-red-700">Topics to revise</p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {result.weakTopics.map((topic) => (
                      <Link
                        key={topic}
                        href={`/jamb/practice?topic=${encodeURIComponent(topic)}`}
                        className="rounded-full border border-red-100 bg-white px-3 py-1.5 text-xs font-bold text-red-700"
                      >
                        {topic}
                      </Link>
                    ))}
                  </div>
                </div>
              )}
            </section>
          )}

          <section className="mt-6 space-y-4 pb-8">
            <h2 className="text-xl font-black text-brand-blue">Review every question</h2>
            {orderedQuestions.map((q, index) => {
              const chosen = String(answers[q.id] || '').toLowerCase();
              const correctLetter = String(q.correct_answer || '').trim().toLowerCase();
              const isCorrect = Boolean(chosen) && chosen === correctLetter;
              const options = [q.option_a, q.option_b, q.option_c, q.option_d];
              const chosenIndex = 'abcd'.indexOf(chosen);
              const correctIndex = 'abcd'.indexOf(correctLetter);
              return (
                <article key={q.id} className="rounded-2xl border border-slate-200 bg-white p-4">
                  <p className="font-bold text-slate-900">
                    {index + 1}. {q.question}
                  </p>
                  <div className="mt-2 flex flex-wrap gap-2 text-xs">
                    <span className="rounded-full bg-blue-50 px-2 py-1 font-bold text-blue-800">{q.subject}</span>
                    {q.topic && <span className="rounded-full bg-purple-100 px-2 py-1 font-bold text-purple-700">{q.topic}</span>}
                    {q.year && <span className="rounded-full bg-slate-100 px-2 py-1 font-bold text-slate-600">JAMB {q.year}</span>}
                  </div>
                  <p className={`mt-3 text-sm font-bold ${isCorrect ? 'text-green-700' : 'text-red-700'}`}>
                    {isCorrect ? '✓ Correct' : chosen ? '✗ Incorrect' : '— Not answered'} ·{' '}
                    {chosen ? `Your answer: ${optionLetter(chosenIndex)} (${options[chosenIndex] || ''})` : 'You did not answer'}
                  </p>
                  {!isCorrect && correctLetter && (
                    <p className="mt-1 text-sm text-slate-700">
                      Correct answer: {correctLetter.toUpperCase()} ({options[correctIndex] || ''})
                    </p>
                  )}
                  {q.explanation ? (
                    <p className="mt-2 rounded-xl bg-slate-50 p-3 text-sm leading-6 text-slate-600">
                      <strong>Explanation:</strong> {q.explanation}
                    </p>
                  ) : (
                    <p className="mt-2 text-xs text-slate-400">No explanation has been added for this question yet.</p>
                  )}
                </article>
              );
            })}
          </section>
        </div>
      </main>
    );
  }

  // ---------- Exam screen ----------
  const current = orderedQuestions[currentIndex];
  const answeredCount = Object.keys(answers).length;
  const flaggedCount = Object.keys(flagged).length;
  const lowTime = timeLeft <= 300;
  const activeSubject = (current?.subject || '').trim() || subjectList[0] || 'General';
  const subjectNumbers = indexesBySubject.get(activeSubject) || [];

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-5xl items-center gap-2 px-3 py-2.5 sm:gap-4 sm:px-4">
          <button
            onClick={() => setConfirmLeave(true)}
            aria-label="Leave exam"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-500"
          >
            ✕
          </button>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-extrabold text-brand-blue sm:text-base">{examTitle}</p>
            <p className="text-xs text-slate-500">
              {answeredCount}/{total} answered · {flaggedCount} flagged
            </p>
          </div>
          <div
            className={`rounded-xl px-3 py-1.5 text-center font-black tabular-nums ${
              lowTime ? 'animate-pulse bg-red-100 text-red-700' : 'bg-brand-blue/10 text-brand-blue'
            }`}
            aria-label="Time remaining"
          >
            ⏱ {formatClock(timeLeft)}
          </div>
          <button
            onClick={() => setShowGrid((prev) => !prev)}
            className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-extrabold text-slate-700 sm:text-sm"
            aria-expanded={showGrid}
          >
            {showGrid ? 'Hide' : 'Questions'}
          </button>
          <button
            onClick={() => setConfirmSubmit(true)}
            className="rounded-xl bg-brand-yellow px-3 py-2 text-xs font-extrabold text-brand-dark sm:px-4 sm:text-sm"
          >
            Submit
          </button>
        </div>

        <div className="mx-auto flex max-w-5xl gap-2 overflow-x-auto px-3 pb-2 sm:px-4">
          {subjectList.map((subject) => {
            const indexes = indexesBySubject.get(subject) || [];
            const isActive = subject === activeSubject;
            return (
              <button
                key={subject}
                onClick={() => goto(indexes[0] ?? 0)}
                className={`whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-bold ${
                  isActive ? 'bg-brand-blue text-white' : 'bg-slate-100 text-slate-600'
                }`}
              >
                {subject}
              </button>
            );
          })}
        </div>

        {showGrid && (
          <div className="mx-auto max-w-5xl border-t border-slate-100 bg-white px-3 py-3 sm:px-4">
            <div className="flex flex-wrap items-center gap-3 pb-3 text-[10px] font-bold text-slate-500">
              <span className="flex items-center gap-1"><span className="inline-block h-3 w-3 rounded bg-blue-500" /> answered</span>
              <span className="flex items-center gap-1"><span className="inline-block h-3 w-3 rounded border-2 border-slate-300 bg-white" /> unanswered</span>
              <span className="flex items-center gap-1"><span className="inline-block h-3 w-3 rounded border-2 border-amber-400 bg-amber-100" /> flagged</span>
              <span className="ml-auto">{activeSubject}</span>
            </div>
            <div className="grid grid-cols-8 gap-1.5 sm:grid-cols-12">
              {subjectNumbers.map((globalIndex, i) => {
                const q = orderedQuestions[globalIndex];
                const isAnswered = Boolean(answers[q.id]);
                const isFlagged = Boolean(flagged[q.id]);
                const isCurrent = globalIndex === currentIndex;
                return (
                  <button
                    key={q.id}
                    onClick={() => goto(globalIndex)}
                    aria-label={`Go to ${activeSubject} question ${i + 1}`}
                    className={`h-9 rounded-lg text-xs font-extrabold ${
                      isCurrent ? 'ring-2 ring-brand-blue ring-offset-1' : ''
                    } ${
                      isFlagged
                        ? 'border-2 border-amber-400 bg-amber-100 text-amber-800'
                        : isAnswered
                          ? 'bg-blue-500 text-white'
                          : 'border-2 border-slate-200 bg-white text-slate-600'
                    }`}
                  >
                    {i + 1}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </header>

      {restored && (
        <div className="bg-green-50 px-4 py-2 text-center text-xs font-bold text-green-800">
          ✓ We restored your saved exam session — the timer continued from where it stopped.
        </div>
      )}

      <main className="mx-auto max-w-3xl px-3 pb-40 pt-4 sm:px-4">
        <div className="rounded-3xl border border-slate-200 bg-white shadow-sm">
          <div className="p-5 sm:p-7">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-bold uppercase tracking-wider text-slate-400">
                {activeSubject} · Question {subjectNumbers.indexOf(currentIndex) + 1} of {subjectNumbers.length}
              </p>
              <button
                onClick={() => toggleFlag(current.id)}
                className={`rounded-full px-3 py-1.5 text-xs font-extrabold ${
                  flagged[current.id] ? 'bg-amber-100 text-amber-800 ring-1 ring-amber-300' : 'bg-slate-100 text-slate-500'
                }`}
                aria-pressed={Boolean(flagged[current.id])}
              >
                {flagged[current.id] ? '🚩 Flagged' : '⚐ Flag for review'}
              </button>
            </div>

            <p className="mt-4 text-base font-bold leading-7 text-slate-900 sm:text-lg">
              {currentIndex + 1}. {current.question}
            </p>

            <div className="mt-6 space-y-3">
              {['a', 'b', 'c', 'd'].map((letter, index) => {
                const option = current[`option_${letter}`];
                if (!option) return null;
                const selected = answers[current.id] === letter;
                return (
                  <button
                    key={letter}
                    onClick={() => chooseAnswer(current.id, letter)}
                    className={`flex w-full items-start gap-3 rounded-2xl border px-4 py-4 text-left transition active:scale-[0.99] ${
                      selected ? 'border-brand-blue bg-blue-50 ring-1 ring-brand-blue' : 'border-slate-200 hover:border-brand-blue'
                    }`}
                  >
                    <span
                      className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-sm font-black ${
                        selected ? 'bg-brand-blue text-white' : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {optionLetter(index)}
                    </span>
                    <span className="text-[15px] leading-6 text-slate-800">{option}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </main>

      <nav className="fixed inset-x-0 bottom-0 z-20 border-t border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-3 px-3 py-3 sm:px-4">
          <button
            onClick={() => goto(currentIndex - 1)}
            disabled={currentIndex === 0}
            className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-extrabold text-slate-700 disabled:opacity-40 sm:px-5"
          >
            ← Previous
          </button>
          {currentIndex === total - 1 ? (
            <button
              onClick={() => setConfirmSubmit(true)}
              className="rounded-xl bg-brand-yellow px-6 py-3 text-sm font-extrabold text-brand-dark"
            >
              Finish exam
            </button>
          ) : (
            <button
              onClick={() => goto(currentIndex + 1)}
              className="rounded-xl bg-brand-blue px-6 py-3 text-sm font-extrabold text-white"
            >
              Next →
            </button>
          )}
        </div>
      </nav>

      {confirmSubmit && (
        <div className="fixed inset-0 z-30 flex items-end justify-center bg-slate-900/50 p-4 sm:items-center" role="dialog" aria-modal="true">
          <div className="w-full max-w-md rounded-3xl bg-white p-6 text-center shadow-xl">
            <p className="text-3xl">📤</p>
            <h2 className="mt-2 text-xl font-black text-brand-blue">Submit your exam?</h2>
            <p className="mt-2 text-sm text-slate-500">
              You have answered {answeredCount} of {total} questions.
              {total - answeredCount > 0 && ` The remaining ${total - answeredCount} will be marked as unanswered.`}
            </p>
            <div className="mt-6 flex justify-center gap-3">
              <button
                onClick={() => setConfirmSubmit(false)}
                className="rounded-xl border px-5 py-3 text-sm font-extrabold text-slate-700"
              >
                Keep writing
              </button>
              <button
                onClick={() => handleSubmit(false)}
                className="rounded-xl bg-brand-yellow px-5 py-3 text-sm font-extrabold text-brand-dark"
              >
                Submit now
              </button>
            </div>
          </div>
        </div>
      )}

      {confirmLeave && (
        <div className="fixed inset-0 z-30 flex items-end justify-center bg-slate-900/50 p-4 sm:items-center" role="dialog" aria-modal="true">
          <div className="w-full max-w-md rounded-3xl bg-white p-6 text-center shadow-xl">
            <p className="text-3xl">🚪</p>
            <h2 className="mt-2 text-xl font-black text-brand-blue">Leave this exam?</h2>
            <p className="mt-2 text-sm text-slate-500">
              Your answers are saved on this device and the timer keeps running. Come back to this page to continue exactly
              where you stopped.
            </p>
            <div className="mt-6 flex justify-center gap-3">
              <button
                onClick={() => setConfirmLeave(false)}
                className="rounded-xl bg-brand-blue px-5 py-3 text-sm font-extrabold text-white"
              >
                Keep writing
              </button>
              <Link href="/jamb" className="rounded-xl border px-5 py-3 text-sm font-extrabold text-slate-700">
                Leave
              </Link>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
