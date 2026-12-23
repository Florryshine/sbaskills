import { NextResponse } from 'next/server';
import { requireAdminApi } from '@/lib/require-admin-api';
import { createAdminClient } from '@/lib/supabase-admin';
import { getWeeklyBucket } from '@/lib/student-followups-policy.mjs';

export const dynamic = 'force-dynamic';

export async function GET() {
  const auth = await requireAdminApi();
  if (auth.response) return auth.response;

  try {
    const supabase = createAdminClient();
    const now = new Date();
    const inactiveCutoff = new Date(now.getTime() - 3 * 24 * 60 * 60 * 1000);
    const onboardingCutoff = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    const week = getWeeklyBucket(now);

    const [profilesResult, weakResult, unfinishedResult, logsResult] = await Promise.all([
      supabase.from('profiles')
        .select('id, full_name, email, phone, role, is_active, onboarding_completed, created_at, last_active')
        .eq('role', 'student').eq('is_active', true)
        .order('created_at', { ascending: false }).limit(2000),
      supabase.from('student_topic_mastery')
        .select('user_id, curriculum_topic_id, mastery_score, questions_attempted, last_practiced_at, curriculum_topics(subject, title)')
        .eq('status', 'weak').gte('questions_attempted', 5).lt('mastery_score', 60)
        .order('mastery_score', { ascending: true }).limit(2000),
      supabase.from('quiz_attempts')
        .select('id, student_id, quiz_id, updated_at, quizzes(title)')
        .eq('status', 'in_progress').lte('updated_at', inactiveCutoff.toISOString())
        .order('updated_at', { ascending: true }).limit(500),
      supabase.from('student_intervention_logs')
        .select('student_id, signal_key, signal_type, status, notes, contacted_at, resolved_at, updated_at')
        .limit(5000),
    ]);

    for (const result of [profilesResult, weakResult, unfinishedResult, logsResult]) {
      if (result.error) throw result.error;
    }

    const profiles = profilesResult.data || [];
    const profileById = new Map(profiles.map(profile => [profile.id, profile]));
    const logs = logsResult.data || [];
    const logByKey = new Map(logs.map(log => [`${log.student_id}:${log.signal_key}`, log]));
    const signals = [];

    for (const profile of profiles) {
      const createdAt = profile.created_at ? new Date(profile.created_at) : null;
      const lastActive = profile.last_active ? new Date(`${profile.last_active}T23:59:59+01:00`) : createdAt;
      if (profile.onboarding_completed === false && createdAt && createdAt <= onboardingCutoff) {
        signals.push({
          student_id: profile.id,
          signal_key: 'onboarding-incomplete',
          signal_type: 'onboarding',
          title: 'Onboarding incomplete',
          detail: 'Student has not completed their learning profile.',
          priority: 'medium',
          created_at: profile.created_at,
        });
      }
      if (lastActive && lastActive <= inactiveCutoff && profile.onboarding_completed !== false) {
        signals.push({
          student_id: profile.id,
          signal_key: `inactive:${week}`,
          signal_type: 'inactivity',
          title: 'Inactive for 3+ days',
          detail: profile.last_active ? `Last active: ${profile.last_active}` : 'No activity date recorded.',
          priority: 'medium',
          created_at: profile.last_active || profile.created_at,
        });
      }
    }

    for (const row of weakResult.data || []) {
      const topic = row.curriculum_topics;
      if (!topic?.title || !profileById.has(row.user_id)) continue;
      signals.push({
        student_id: row.user_id,
        signal_key: `weak-topic:${row.curriculum_topic_id}:${week}`,
        signal_type: 'weak_topic',
        title: `Needs help: ${topic.title}`,
        detail: `${topic.subject || 'JAMB'} • ${row.mastery_score}% mastery after ${row.questions_attempted} questions`,
        priority: 'high',
        mastery_score: row.mastery_score,
        questions_attempted: row.questions_attempted,
        action_url: `/jamb/practice?curriculumTopicId=${row.curriculum_topic_id}`,
        created_at: row.last_practiced_at,
      });
    }

    for (const row of unfinishedResult.data || []) {
      const profile = profileById.get(row.student_id);
      if (!profile) continue;
      signals.push({
        student_id: row.student_id,
        signal_key: `unfinished-quiz:${row.id}`,
        signal_type: 'unfinished_quiz',
        title: 'Unfinished quiz',
        detail: row.quizzes?.title ? `Attempt left open: ${row.quizzes.title}` : 'A quiz attempt has been left open.',
        priority: 'low',
        created_at: row.updated_at,
      });
    }

    const interventions = signals.map(signal => ({
      ...signal,
      student: profileById.get(signal.student_id),
      log: logByKey.get(`${signal.student_id}:${signal.signal_key}`) || null,
    })).filter(item => !['resolved', 'dismissed'].includes(item.log?.status))
      .sort((a, b) => {
        const priority = { high: 0, medium: 1, low: 2 };
        return priority[a.priority] - priority[b.priority]
          || new Date(a.created_at || 0) - new Date(b.created_at || 0);
      });

    return NextResponse.json({
      generated_at: now.toISOString(),
      counts: {
        active_students: profiles.length,
        open_interventions: interventions.length,
        weak_topics: interventions.filter(item => item.signal_type === 'weak_topic').length,
        inactive_students: interventions.filter(item => item.signal_type === 'inactivity').length,
        incomplete_onboarding: interventions.filter(item => item.signal_type === 'onboarding').length,
        unfinished_quizzes: interventions.filter(item => item.signal_type === 'unfinished_quiz').length,
      },
      interventions,
    });
  } catch (error) {
    console.error('[admin/student-interventions] GET failed:', error);
    return NextResponse.json({ error: error.message || 'Could not load student interventions.' }, { status: 500 });
  }
}

export async function POST(request) {
  const auth = await requireAdminApi();
  if (auth.response) return auth.response;

  try {
    const body = await request.json();
    const studentId = String(body.student_id || '');
    const signalKey = String(body.signal_key || '');
    const signalType = String(body.signal_type || '');
    const status = String(body.status || '');
    const notes = String(body.notes || '').trim();

    if (!studentId || !signalKey || !['onboarding', 'inactivity', 'weak_topic', 'unfinished_quiz'].includes(signalType)) {
      return NextResponse.json({ error: 'A valid student and intervention signal are required.' }, { status: 400 });
    }
    if (!['open', 'contacted', 'resolved', 'dismissed'].includes(status)) {
      return NextResponse.json({ error: 'Invalid intervention status.' }, { status: 400 });
    }
    if (notes.length > 2000) {
      return NextResponse.json({ error: 'Notes must be 2,000 characters or fewer.' }, { status: 400 });
    }

    const now = new Date().toISOString();
    const supabase = createAdminClient();
    const { data: previous, error: previousError } = await supabase
      .from('student_intervention_logs')
      .select('contacted_at')
      .eq('student_id', studentId)
      .eq('signal_key', signalKey)
      .maybeSingle();
    if (previousError) throw previousError;

    const { data, error } = await supabase.from('student_intervention_logs').upsert({
      student_id: studentId,
      signal_key: signalKey,
      signal_type: signalType,
      status,
      notes: notes || null,
      created_by: auth.user.id,
      contacted_at: status === 'contacted' ? (previous?.contacted_at || now) : previous?.contacted_at || null,
      resolved_at: status === 'resolved' ? now : null,
      updated_at: now,
    }, { onConflict: 'student_id,signal_key' }).select().single();

    if (error) throw error;
    return NextResponse.json({ success: true, log: data });
  } catch (error) {
    console.error('[admin/student-interventions] POST failed:', error);
    return NextResponse.json({ error: error.message || 'Could not save intervention.' }, { status: 500 });
  }
}
