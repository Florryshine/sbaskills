import test from 'node:test';
import assert from 'node:assert/strict';
import { isEligibleForContentNotification, buildContentNotification } from '../lib/notifications/content-notification-policy.mjs';

test('allows active students when content notifications are not disabled', () => {
  assert.equal(isEligibleForContentNotification({ role: 'student', is_active: true }), true);
});

test('does not notify inactive or non-student accounts', () => {
  assert.equal(isEligibleForContentNotification({ role: 'student', is_active: false }), false);
  assert.equal(isEligibleForContentNotification({ role: 'admin', is_active: true }), false);
});

test('respects the existing new_courses notification preference', () => {
  assert.equal(isEligibleForContentNotification({ role: 'student', notification_preferences: { new_courses: false } }), false);
});

test('targets exam and subject when the student has declared them', () => {
  const profile = { role: 'student', target_exams: ['JAMB'], utme_subjects: ['Biology'] };
  assert.equal(isEligibleForContentNotification(profile, { examType: 'JAMB', subject: 'Biology' }), true);
  assert.equal(isEligibleForContentNotification(profile, { examType: 'WAEC', subject: 'Biology' }), false);
  assert.equal(isEligibleForContentNotification(profile, { examType: 'JAMB', subject: 'Chemistry' }), false);
});

test('does not exclude students who have not filled optional targeting fields', () => {
  assert.equal(isEligibleForContentNotification({ role: 'student', target_exams: [], utme_subjects: [] }, { examType: 'JAMB', subject: 'Physics' }), true);
});

test('builds a stable source-based deduplication key into notification metadata', () => {
  const row = buildContentNotification('student-1', {
    title: 'New quiz',
    body: 'A quiz is ready.',
    actionUrl: '/quizzes/quiz-1',
    sourceType: 'quiz',
    sourceId: 'quiz-1',
    examType: 'JAMB',
    subject: 'Biology',
  }, 'quiz:quiz-1');
  assert.equal(row.user_id, 'student-1');
  assert.equal(row.type, 'CONTENT_RELEASED');
  assert.equal(row.metadata.dedupe_key, 'quiz:quiz-1');
  assert.equal(row.metadata.subject, 'Biology');
});
