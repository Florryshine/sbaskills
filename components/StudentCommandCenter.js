'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import { createBrowserClient } from '@/lib/supabase';
import { getUserPoints, updateStreak } from '@/lib/gamification';
import { getLevelInfo } from '@/lib/levels';

function daysUntil(date) {
  return Math.max(0, Math.ceil((date.getTime() - Date.now()) / 86400000));
}

function pct(correct, total) {
  return total ? Math.round((correct / total) * 100) : 0;
}

export default function StudentCommandCenter() {
  const supabase = createBrowserClient();
  const [user, setUser] = useState(null);
  const [profile, setProfile] = useState(null);
  const [mission, setMission] = useState(null);
  const [missionNotice, setMissionNotice] = useState('');
  const [missionRetrying, setMissionRetrying] = useState(false);
  const missionGenerateAttempted = useRef(false);
  const [attempts, setAttempts] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [points, setPoints] = useState(0);
  const [streak, setStreak] = useState(0);
  const [loading, setLoading] = useState(true);
  const [mastery, setMastery] = useState(null);
  const [curriculum, setCurriculum] = useState(null);
  const [target, setTarget] = useState(null);

  useEffect(() => {
    let active = true;

    async function load() {
      const { data: auth } = await supabase.auth.getUser();
      if (!auth?.user) {
        window.location.href = '/login';
        return;
      }

      const userId = auth.user.id;
      setUser(auth.user);

      // Keep the existing streak system, but do not award a new login bonus here.
      await updateStreak(userId);

      const [profileResult, onboardingResult, pointsResult, targetResult, attemptsResult, notificationsResult] = await Promise.all([
        supabase.from('profiles').select('full_name, target_score, target_course, preferred_institution, utme_subjects, interests, target_exams, student_level, goal_title, goal_target, state, guardian_name, guardian_phone, guardian_email, avatar_url').eq('id', userId).maybeSingle(),
        // Fetched apart from the main profile query: if the live schema lacks
        // this column the dashboard must still load instead of failing wholesale.
        supabase.from('profiles').select('onboarding_completed').eq('id', userId).maybeSingle().then((r) => r.data?.onboarding_completed, () => undefined),
        getUserPoints(userId),
        supabase.from('student_exam_targets').select('exam_type, exam_year, curriculum_id').eq('user_id', userId).eq('status', 'active').eq('exam_type', 'JAMB').order('exam_year', { ascending: false }).limit(1).maybeSingle(),
        supabase.from('jamb_practice_attempts').select('id, subject, topic, score, total_questions, weak_topics, completed_at').eq('user_id', userId).order('completed_at', { ascending: false }).limit(20),
        supabase.from('student_notifications').select('id, type, title, body, action_url, created_at, read_at').eq('user_id', userId).order('created_at', { ascending: false }).limit(5),
      ]);

      let curriculum = null;
      if (targetResult.data?.curriculum_id) {
        const { data } = await supabase.from('curricula').select('id, code, name, exam_start_date, exam_end_date, date_status, effective_from_year, effective_to_year').eq('id', targetResult.data.curriculum_id).maybeSingle();
        curriculum = data;
      }
      if (!curriculum) {
        const { data } = await supabase.from('curricula')
          .select('id, code, name, exam_start_date, exam_end_date, date_status, effective_from_year, effective_to_year')
          .eq('exam_type', 'JAMB')
          .eq('status', 'active')
          .order('effective_from_year', { ascending: false })
          .limit(1)
          .maybeSingle();
        curriculum = data;
      }

      let masteryResult = { data: null };
      if (curriculum?.id) {
        masteryResult = await supabase.from('student_progress_summary')
          .select('mastery_percent, topics_total, topics_started, topics_mastered')
          .eq('user_id', userId)
          .eq('curriculum_id', curriculum.id)
          .maybeSingle();
      }

      let missionResult = { data: null, error: null };
      if (curriculum?.id) {
        missionResult = await supabase
          .from('student_daily_missions')
          .select('id, title, mission_date, status, target_minutes, completed_at, student_daily_mission_items(id, item_order, activity_type, subject, topic, target_count, completed, question_ids, knowledge_asset_id, game_topic_id)')
          .eq('user_id', userId)
          .eq('curriculum_id', curriculum.id)
          .eq('mission_date', new Date(Date.now() + 60 * 60 * 1000).toISOString().slice(0, 10))
          .maybeSingle();

        // Do not leave the student waiting for a scheduled worker if today's mission is missing.
        if (!missionResult.data && targetResult.data?.exam_type === 'JAMB' && !missionGenerateAttempted.current) {
          missionGenerateAttempted.current = true;
          try {
            const response = await fetch('/api/daily-mission/generate', { method: 'POST' });
            if (response.ok) {
              missionResult = await supabase
                .from('student_daily_missions')
                .select('id, title, mission_date, status, target_minutes, completed_at, student_daily_mission_items(id, item_order, activity_type, subject, topic, target_count, completed, question_ids, knowledge_asset_id, game_topic_id)')
                .eq('user_id', userId)
                .eq('curriculum_id', curriculum.id)
                .eq('mission_date', new Date(Date.now() + 60 * 60 * 1000).toISOString().slice(0, 10))
                .maybeSingle();
            } else {
              const payload = await response.json().catch(() => ({}));
              console.warn('Daily mission could not be prepared:', payload.error || response.statusText || response.status);
              setMissionNotice('Your mission is not ready yet');
            }
          } catch (missionError) {
            setMissionNotice('Your mission is not ready yet');
            console.warn('Daily mission generation request failed:', missionError);
          }
        }
      }

      if (!active) return;
      // onboarding_completed is read in its own query (see above); merge it back in.
      setProfile(profileResult.data ? { ...profileResult.data, onboarding_completed: onboardingResult ?? profileResult.data.onboarding_completed } : profileResult.data);
      setPoints(pointsResult.total_points || 0);
      setStreak(pointsResult.streak_days || 0);
      setAttempts(attemptsResult.data || []);
      setNotifications(notificationsResult.data || []);
      setMastery(masteryResult.data || null);
      setMission(missionResult.data || null);
      setCurriculum(curriculum);
      setTarget(targetResult.data || null);
      setLoading(false);
    }

    load().catch((error) => {
      console.error('Command centre load error:', error);
      if (active) setLoading(false);
    });

    return () => { active = false; };
  }, []);

  const stats = useMemo(() => {
    const total = attempts.reduce((sum, a) => sum + (a.total_questions || 0), 0);
    const correct = attempts.reduce((sum, a) => sum + (a.score || 0), 0);
    const subjectTotals = {};
    attempts.forEach((a) => {
      if (!a.subject) return;
      subjectTotals[a.subject] ||= { correct: 0, total: 0 };
      subjectTotals[a.subject].correct += a.score || 0;
      subjectTotals[a.subject].total += a.total_questions || 0;
    });
    const ranked = Object.entries(subjectTotals)
      .map(([subject, v]) => ({ subject, accuracy: pct(v.correct, v.total) }))
      .sort((a, b) => b.accuracy - a.accuracy);

    return {
      accuracy: pct(correct, total),
      attempts: attempts.length,
      strongest: ranked[0] || null,
      weakest: ranked[ranked.length - 1] || null,
    };
  }, [attempts]);

  const level = getLevelInfo(points);
  const examDate = curriculum?.exam_start_date ? new Date(`${curriculum.exam_start_date}T00:00:00+01:00`) : null;
  const examDays = examDate ? daysUntil(examDate) : null;
  const targetLabel = target?.exam_year ? `${target.exam_type} ${target.exam_year}` : 'JAMB';
  const focusSubjects = Array.isArray(profile?.interests) ? profile.interests.filter(Boolean).slice(0, 4) : [];
  const profileNeedsUpdate = !profile?.onboarding_completed || !profile?.target_course || !profile?.target_score || !profile?.guardian_phone;
  const masteryPercent = mastery?.mastery_percent || 0;
  const missionItems = [...(mission?.student_daily_mission_items || [])].sort((a, b) => (a.item_order || 0) - (b.item_order || 0));
  const completedItems = missionItems.filter((item) => item.completed).length;
  const missionProgress = missionItems.length ? Math.round((completedItems / missionItems.length) * 100) : 0;
  const firstItem = missionItems.find((item) => !item.completed) || missionItems[0];
  const firstHref = firstItem?.id
    ? `/jamb/practice?item=${encodeURIComponent(firstItem.id)}`
    : '/jamb/practice';

  if (loading) {
    return (
      <>
        <Navbar />
        <main className="min-h-screen bg-slate-50 flex items-center justify-center">
          <div className="text-center"><p className="text-4xl">🎯</p><p className="mt-3 font-bold text-brand-blue">Preparing your command centre...</p></div>
        </main>
        <Footer />
      </>
    );
  }

  return (
    <>
      <Navbar />
      <main className="min-h-screen bg-slate-50 pb-16">
        <div className="mx-auto max-w-6xl px-4 py-6 sm:py-8">
          <section className="rounded-3xl bg-brand-blue p-6 text-white shadow-sm sm:p-8">
            <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
              <div>
                <p className="text-xs font-extrabold uppercase tracking-[0.2em] text-blue-100">{targetLabel} • STUDENT COMMAND CENTRE</p>
                <h1 className="mt-2 text-3xl font-black sm:text-4xl">
                  What are we doing today, {profile?.full_name?.split(' ')[0] || user?.email?.split('@')[0]}?
                </h1>
                <p className="mt-2 max-w-2xl text-sm text-blue-100">One clear mission. Then your next best action. No feature hunting.</p>
              </div>
              <div className="rounded-2xl bg-white/10 px-5 py-4 text-left lg:min-w-52">
                <p className="text-xs font-bold text-blue-100">Exam countdown</p>
                <p className="mt-1 text-3xl font-black">{examDays === null ? '—' : `${examDays} days`}</p>
                <p className="text-xs text-blue-100">{curriculum?.exam_start_date ? `${new Date(`${curriculum.exam_start_date}T00:00:00+01:00`).toLocaleDateString('en-NG', { day: 'numeric', month: 'short', year: 'numeric' })}${curriculum.date_status !== 'official' ? ' • working date' : ''}` : 'Exam date not set'}</p>
              </div>
            </div>
          </section>

          <section className="mt-5 grid gap-4 md:grid-cols-2">
            <div className="rounded-3xl border bg-white p-5 shadow-sm sm:p-6">
              <p className="text-xs font-extrabold uppercase tracking-[0.18em] text-slate-400">YOUR PERSONAL TARGET</p>
              <h2 className="mt-2 text-xl font-black text-brand-blue">{profile?.goal_title || 'Your next milestone starts here'}</h2>
              <p className="mt-2 text-sm leading-6 text-slate-500">{profile?.target_score ? 'Target JAMB score: ' + profile.target_score + '/400' : (profile?.goal_target ? 'Your target: ' + profile.goal_target : 'Set a clear score or grade target and use your progress to measure how close you are.')}</p>
              {profile?.target_course ? <p className="mt-3 text-sm font-bold text-slate-700">Intended course: {profile.target_course}</p> : null}
              {profile?.preferred_institution ? <p className="mt-1 text-sm text-slate-600">Preferred institution: {profile.preferred_institution}</p> : null}
              {profile?.utme_subjects?.length ? <p className="mt-1 text-sm text-slate-600">UTME subjects: {profile.utme_subjects.join(', ')}</p> : null}
              <div className="mt-4 flex flex-wrap gap-2">
                <Link href="/jamb/progress" className="inline-flex rounded-xl bg-blue-50 px-4 py-2 text-sm font-extrabold text-brand-blue">Track my progress →</Link>
                <Link href="/student-profile" className="inline-flex rounded-xl border border-blue-100 px-4 py-2 text-sm font-extrabold text-brand-blue hover:bg-blue-50">Edit student profile</Link>
              </div>
            </div>
            <div className="rounded-3xl border bg-white p-5 shadow-sm sm:p-6">
              <p className="text-xs font-extrabold uppercase tracking-[0.18em] text-slate-400">PICK UP A SUBJECT</p>
              <h2 className="mt-2 text-xl font-black text-brand-blue">Practise what you selected</h2>
              {focusSubjects.length ? (
                <div className="mt-4 flex flex-wrap gap-2">
                  {focusSubjects.map((subject) => <Link key={subject} href={'/jamb/practice?subject=' + encodeURIComponent(subject)} className="rounded-full border border-blue-100 bg-blue-50 px-3 py-2 text-sm font-bold text-brand-blue hover:border-brand-blue">{subject} →</Link>)}
                </div>
              ) : (
                <p className="mt-2 text-sm leading-6 text-slate-500">Choose a subject to begin. You can practise a subject directly or start a mixed set.</p>
              )}
              <Link href="/jamb/practice" className="mt-4 inline-flex text-sm font-extrabold text-brand-blue">Start mixed practice →</Link>
            </div>
          </section>

          <section className="mt-5 grid gap-5 lg:grid-cols-[1.5fr_1fr]">
            <div className="rounded-3xl border bg-white p-6 shadow-sm">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="text-xs font-extrabold uppercase tracking-[0.18em] text-brand-yellow">TODAY'S MISSION</p>
                  <h2 className="mt-1 text-2xl font-black text-slate-900">{mission?.title || 'Your mission is being prepared'}</h2>
                  <p className="mt-1 text-sm text-slate-500">{mission?.target_minutes || 30} minutes • {missionItems.length || 0} activities</p>
                </div>
                <span className="rounded-full bg-blue-50 px-3 py-1 text-xs font-extrabold text-brand-blue">{mission?.status || 'Not ready'}</span>
              </div>
              <div className="mt-5 h-3 overflow-hidden rounded-full bg-slate-100">
                <div className="h-full rounded-full bg-brand-blue transition-all" style={{ width: `${missionProgress}%` }} />
              </div>
              <p className="mt-2 text-xs font-bold text-slate-500">{completedItems}/{missionItems.length || 0} complete</p>

              {missionItems.length ? (
                <div className="mt-5 space-y-3">
                  {missionItems.map((item, index) => (
                    <div key={item.id} className="flex items-center gap-3 rounded-2xl border p-4">
                      <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-black ${item.completed ? 'bg-green-100 text-green-700' : 'bg-blue-50 text-brand-blue'}`}>
                        {item.completed ? '✓' : index + 1}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="font-extrabold text-slate-800">{item.activity_type === 'practice' ? 'Practice' : item.activity_type || 'Study'}{item.subject ? ` • ${item.subject}` : ''}</p>
                        {item.topic && <p className="mt-0.5 truncate text-xs text-slate-500">{item.topic}</p>}
                      </div>
                      <span className="text-xs font-bold text-slate-400">{item.target_count || 1}x</span>
                    </div>
                  ))}
                  <Link href={firstHref} className="mt-2 block rounded-2xl bg-brand-yellow px-5 py-3 text-center font-black text-brand-dark">
                    {mission.status === 'completed' ? 'Mission complete ✓' : 'Start mission →'}
                  </Link>
                </div>
              ) : (
                <div className="mt-5 rounded-2xl bg-slate-50 p-5">
                  <p className="font-bold text-slate-800">{missionNotice || 'Preparing today’s study mission…'}</p>
                  {!missionNotice && <p className="mt-1 text-sm text-slate-500">Your mission will be built from available JAMB questions and your study focus.</p>}
                  <div className="mt-4 flex flex-wrap gap-3">
                    <button type="button" disabled={missionRetrying} onClick={async () => { setMissionRetrying(true); setMissionNotice(''); try { const response = await fetch('/api/daily-mission/generate', { method: 'POST' }); if (!response.ok) { const payload = await response.json().catch(() => ({})); console.warn('Daily mission retry failed:', payload.error || response.statusText || response.status); setMissionNotice('Your mission is not ready yet'); } else { window.location.reload(); } } catch (error) { setMissionNotice('Your mission is not ready yet'); } finally { setMissionRetrying(false); } }} className="rounded-xl bg-brand-blue px-4 py-2 text-sm font-extrabold text-white disabled:opacity-60">{missionRetrying ? 'Preparing…' : 'Try again'}</button>
                    <Link href="/jamb/practice" className="inline-block rounded-xl bg-brand-yellow px-4 py-2 text-sm font-extrabold text-brand-dark">Quick practice →</Link>
                  </div>
                </div>
              )}
            </div>

            <div className="space-y-5">
              <div className="rounded-3xl border bg-white p-6 shadow-sm">
                <div className="flex items-center justify-between">
                  <div><p className="text-xs font-extrabold uppercase tracking-[0.18em] text-slate-400">YOUR LEVEL</p><p className="mt-1 text-2xl font-black text-brand-blue">Level {level.level}</p></div>
                  <span className="text-3xl">🔥</span>
                </div>
                <div className="mt-4 grid grid-cols-2 gap-3">
                  <div className="rounded-2xl bg-slate-50 p-3"><p className="text-xl font-black">{points}</p><p className="text-xs text-slate-500">XP</p></div>
                  <div className="rounded-2xl bg-slate-50 p-3"><p className="text-xl font-black">{streak}</p><p className="text-xs text-slate-500">day streak</p></div>
                </div>
                <div className="mt-4 h-2 rounded-full bg-slate-100"><div className="h-full rounded-full bg-brand-blue" style={{width:`${Math.min(100, level.progressPct || 0)}%`}} /></div>
              </div>

              <div className="rounded-3xl border bg-white p-6 shadow-sm">
                <p className="text-xs font-extrabold uppercase tracking-[0.18em] text-slate-400">PERFORMANCE</p>
                <div className="mt-4 grid grid-cols-2 gap-3">
                  <div><p className="text-2xl font-black">{stats.accuracy}%</p><p className="text-xs text-slate-500">accuracy</p></div>
                  <div><p className="text-2xl font-black">{stats.attempts}</p><p className="text-xs text-slate-500">practice sessions</p></div>
                </div>
                <div className="mt-4 text-sm">
                  <p><span className="font-bold text-green-700">Strongest:</span> {stats.strongest ? `${stats.strongest.subject} (${stats.strongest.accuracy}%)` : 'Not enough data'}</p>
                  <p className="mt-1"><span className="font-bold text-red-700">Weakest:</span> {stats.weakest ? `${stats.weakest.subject} (${stats.weakest.accuracy}%)` : 'Not enough data'}</p>
                </div>
                <div className="mt-4 flex flex-wrap gap-3"><Link href="/jamb/progress" className="text-sm font-extrabold text-brand-blue">View full progress →</Link><Link href="/jamb/syllabus-mastery" className="text-sm font-extrabold text-brand-blue">Syllabus mastery →</Link></div>
              </div>
            </div>
          </section>

          <section className="mt-4 rounded-2xl border border-blue-100 bg-white p-4 shadow-sm sm:flex sm:items-center sm:justify-between sm:gap-4">
            <div>
              <p className="font-extrabold text-slate-900">{profileNeedsUpdate ? 'Complete or update your student profile' : 'Your student profile'}</p>
              <p className="mt-1 text-sm leading-5 text-slate-600">{profileNeedsUpdate ? 'Add missing details such as your target score, intended course and parent/guardian contact. You can return and edit these details anytime.' : 'Your student details are saved. Update your course, target score or contact information whenever they change.'}</p>
            </div>
            <Link href="/student-profile" className="mt-3 inline-flex shrink-0 items-center justify-center rounded-xl bg-brand-blue px-4 py-3 text-sm font-extrabold text-white hover:opacity-90 sm:mt-0">{profileNeedsUpdate ? 'Complete / update profile →' : 'Edit student profile →'}</Link>
          </section>

          <section className="mt-5 grid gap-5 md:grid-cols-3">
            <div className="rounded-3xl border bg-white p-6 shadow-sm">
              <p className="text-xs font-extrabold uppercase tracking-[0.18em] text-slate-400">EXAM TARGET</p>
              <h2 className="mt-2 text-xl font-black text-brand-blue">{targetLabel}</h2>
              <p className="mt-1 text-sm text-slate-500">{profile?.target_course ? `Target course: ${profile.target_course}` : "You have not set your target course yet."}</p>
              {profile?.target_score ? <p className="mt-3 rounded-xl bg-slate-50 px-3 py-2 text-sm font-extrabold">Target score: {profile.target_score}/400</p> : null}
              <Link href="/student-profile" className="mt-3 inline-flex rounded-xl bg-blue-50 px-4 py-2 text-sm font-extrabold text-brand-blue hover:bg-blue-100">{profile?.target_course ? 'Update course' : 'Add target course'} →</Link>
            </div>
            <div className="rounded-3xl border bg-white p-6 shadow-sm">
              <p className="text-xs font-extrabold uppercase tracking-[0.18em] text-slate-400">SYLLABUS MASTERY</p>
              <div className="mt-2 flex items-end justify-between gap-3"><h2 className="text-3xl font-black text-brand-blue">{masteryPercent}%</h2><span className="text-xs font-bold text-slate-500">{mastery?.topics_mastered || 0}/{mastery?.topics_total || 0} mastered</span></div>
              <div className="mt-3 h-2 rounded-full bg-slate-100"><div className="h-full rounded-full bg-brand-blue" style={{ width: `${masteryPercent}%` }} /></div>
              <Link href="/jamb/syllabus-mastery" className="mt-3 inline-block text-sm font-extrabold text-brand-blue">Open mastery →</Link>
            </div>
            <div className="rounded-3xl border bg-white p-6 shadow-sm">
              <p className="text-xs font-extrabold uppercase tracking-[0.18em] text-slate-400">KEEP THE STREAK</p>
              <h2 className="mt-2 text-xl font-black">{streak} day{streak === 1 ? "" : "s"}</h2>
              <p className="mt-1 text-sm text-slate-500">Practice today to keep building momentum.</p>
              <Link href="/jamb/practice" className="mt-3 inline-block rounded-xl bg-brand-yellow px-4 py-2 text-sm font-black text-brand-dark">Practice now →</Link>
            </div>
          </section>
          <section className="mt-5 grid gap-5 md:grid-cols-2">
            <div className="rounded-3xl border bg-white p-6 shadow-sm">
              <div className="flex items-center justify-between"><h2 className="text-xl font-black">Next best actions</h2><span>⚡</span></div>
              <div className="mt-4 space-y-3">
                <Link href="/jamb/practice" className="flex items-center justify-between rounded-2xl border p-4 hover:border-brand-blue"><span><b>Quick practice</b><br/><small className="text-slate-500">Do 10 JAMB questions</small></span><span>→</span></Link>
                <Link href="/jamb/study" className="flex items-center justify-between rounded-2xl border p-4 hover:border-brand-blue"><span><b>Study your subjects</b><br/><small className="text-slate-500">Continue your syllabus journey</small></span><span>→</span></Link>
                <Link href="/jamb/progress" className="flex items-center justify-between rounded-2xl border p-4 hover:border-brand-blue"><span><b>Check weak areas</b><br/><small className="text-slate-500">See what needs more work</small></span><span>→</span></Link>
              </div>
            </div>

            <div className="rounded-3xl border bg-white p-6 shadow-sm">
              <div className="flex items-center justify-between"><h2 className="text-xl font-black">Notifications</h2><Link href="/notifications" className="text-sm font-extrabold text-brand-blue">View all →</Link></div>
              {notifications.length ? (
                <div className="mt-4 space-y-3">
                  {notifications.slice(0, 3).map((n) => (
                    <Link key={n.id} href={n.action_url || '#'} className={`block rounded-2xl p-4 ${n.read_at ? 'bg-slate-50' : 'bg-blue-50'}`}>
                      <p className="font-bold text-slate-800">{n.title}</p>
                      <p className="mt-1 text-xs text-slate-500">{n.body}</p>
                    </Link>
                  ))}
                </div>
              ) : (
                <p className="mt-4 rounded-2xl bg-slate-50 p-4 text-sm text-slate-500">Nothing new. Keep moving.</p>
              )}
            </div>
          </section>
        </div>
      </main>
      <Footer />
    </>
  );
}
