import { createAdminClient } from '@/lib/supabase-admin';
import { shouldSendFollowup, buildFollowupNotification, getNigeriaDateKey, getWeeklyBucket } from './student-followups-policy.mjs';

const PAGE_SIZE = 500;

async function insertOnce(supabase, row) {
  const { data: existing, error: lookupError } = await supabase
    .from('student_notifications')
    .select('id')
    .eq('user_id', row.user_id)
    .eq('type', row.type)
    .contains('metadata', { dedupe_key: row.metadata.dedupe_key })
    .limit(1)
    .maybeSingle();

  if (lookupError) throw lookupError;
  if (existing) return false;

  const { error: insertError } = await supabase.from('student_notifications').insert(row);
  if (insertError) {
    // A concurrent cron invocation may race. Treat only unique conflicts as already handled.
    if (insertError.code === '23505') return false;
    throw insertError;
  }
  return true;
}

export async function runStudentFollowups(now = new Date()) {
  const supabase = createAdminClient();
  const today = getNigeriaDateKey(now);
  const week = getWeeklyBucket(now);
  const inactiveCutoff = new Date(now.getTime() - 3 * 24 * 60 * 60 * 1000).toISOString();
  const onboardingCutoff = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();
  const unfinishedCutoff = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();

  let onboarding = 0;
  let inactivity = 0;
  let unfinishedQuizzes = 0;
  let weakTopicRecommendations = 0;
  let offset = 0;
  const profilesById = new Map();

  while (true) {
    const { data: profiles, error } = await supabase
      .from('profiles')
      .select('id, role, is_active, onboarding_completed, created_at, last_active, notification_preferences')
      .eq('role', 'student')
      .eq('is_active', true)
      .order('id')
      .range(offset, offset + PAGE_SIZE - 1);

    if (error) throw error;
    if (!profiles?.length) break;

    for (const profile of profiles) {
      profilesById.set(profile.id, profile);
      if (!shouldSendFollowup(profile)) continue;

      const createdAt = profile.created_at ? new Date(profile.created_at).getTime() : 0;
      const lastActive = profile.last_active ? new Date(`${profile.last_active}T23:59:59+01:00`).getTime() : 0;

      if (profile.onboarding_completed === false && createdAt > 0 && createdAt <= new Date(onboardingCutoff).getTime()) {
        const row = buildFollowupNotification({
          userId: profile.id,
          type: 'ONBOARDING_INCOMPLETE',
          title: 'Finish setting up your learning profile',
          body: 'Complete your profile so SBA can guide your study plan and recommend relevant practice.',
          actionUrl: '/onboarding',
          dedupeKey: `onboarding-incomplete:${profile.id}`,
        });
        if (await insertOnce(supabase, row)) onboarding++;
      }

      const inactive = profile.last_active
        ? lastActive <= new Date(inactiveCutoff).getTime()
        : createdAt > 0 && createdAt <= new Date(inactiveCutoff).getTime();

      if (inactive && profile.onboarding_completed !== false) {
        const row = buildFollowupNotification({
          userId: profile.id,
          type: 'STUDENT_INACTIVE',
          title: 'Your learning journey is waiting',
          body: 'You have been away for a few days. Come back and continue from where you stopped.',
          actionUrl: '/dashboard',
          dedupeKey: `inactive:${profile.id}:${week}`,
          metadata: { followup_date: today },
        });
        if (await insertOnce(supabase, row)) inactivity++;
      }
    }

    if (profiles.length < PAGE_SIZE) break;
    offset += PAGE_SIZE;
  }

  const { data: attempts, error: attemptsError } = await supabase
    .from('quiz_attempts')
    .select('id, student_id, quiz_id, updated_at, quizzes(title, is_published)')
    .eq('status', 'in_progress')
    .lte('updated_at', unfinishedCutoff)
    .not('student_id', 'is', null)
    .limit(500);

  if (attemptsError) throw attemptsError;

  for (const attempt of attempts || []) {
    if (attempt.quizzes?.is_published === false) continue;
    const { data: profile, error: profileError } = await supabase
      .from('profiles')
      .select('id, role, is_active, notification_preferences')
      .eq('id', attempt.student_id)
      .maybeSingle();
    if (profileError) throw profileError;
    if (!shouldSendFollowup(profile)) continue;

    const row = buildFollowupNotification({
      userId: attempt.student_id,
      type: 'QUIZ_UNFINISHED',
      title: 'Continue your unfinished quiz',
      body: attempt.quizzes?.title
        ? `You still have an unfinished attempt for "${attempt.quizzes.title}". Pick up where you left off.`
        : 'You have an unfinished quiz attempt. Pick up where you left off.',
      actionUrl: `/quizzes/${attempt.quiz_id}`,
      dedupeKey: `unfinished-quiz:${attempt.id}`,
      metadata: { attempt_id: attempt.id, quiz_id: attempt.quiz_id },
    });
    if (await insertOnce(supabase, row)) unfinishedQuizzes++;
  }


  // Turn reliable weak-topic evidence into a concrete next action. Require at
  // least five attempts so one or two unlucky answers do not label a student
  // as weak. This uses the existing topic mastery records and notification
  // preferences; it does not create a parallel analytics store.
  let masteryOffset = 0;
  while (true) {
    const { data: weakRows, error: masteryError } = await supabase
      .from('student_topic_mastery')
      .select('user_id, curriculum_topic_id, mastery_score, questions_attempted, curriculum_topics(subject, title)')
      .eq('status', 'weak')
      .gte('questions_attempted', 5)
      .lt('mastery_score', 60)
      .order('user_id')
      .order('curriculum_topic_id')
      .range(masteryOffset, masteryOffset + PAGE_SIZE - 1);

    if (masteryError) throw masteryError;
    if (!weakRows?.length) break;

    for (const row of weakRows) {
      const profile = profilesById.get(row.user_id);
      const topic = row.curriculum_topics;
      if (!shouldSendFollowup(profile, 'study_recommendations') || !topic?.title) continue;

      const subject = topic.subject || '';
      const actionUrl = subject
        ? `/jamb/practice?subject=${encodeURIComponent(subject)}&topic=${encodeURIComponent(topic.title)}`
        : `/jamb/practice?topic=${encodeURIComponent(topic.title)}`;

      const notification = buildFollowupNotification({
        userId: row.user_id,
        type: 'WEAK_TOPIC_RECOMMENDATION',
        title: `Let's strengthen ${topic.title}`,
        body: `Your recent practice shows ${topic.title} needs more work. Complete a focused practice set and review the explanations.`,
        actionUrl,
        dedupeKey: `weak-topic:${row.user_id}:${row.curriculum_topic_id}:${week}`,
        metadata: {
          curriculum_topic_id: row.curriculum_topic_id,
          subject,
          topic: topic.title,
          mastery_score: row.mastery_score,
          questions_attempted: row.questions_attempted,
        },
      });

      if (await insertOnce(supabase, notification)) weakTopicRecommendations++;
    }

    if (weakRows.length < PAGE_SIZE) break;
    masteryOffset += PAGE_SIZE;
  }

  return { date: today, onboarding, inactivity, unfinishedQuizzes, weakTopicRecommendations };
}
