import test from 'node:test';
import assert from 'node:assert/strict';
import { shouldSendFollowup, buildFollowupNotification, getWeeklyBucket } from '../lib/student-followups-policy.mjs';

test('only active student accounts receive follow-ups', () => {
  assert.equal(shouldSendFollowup({ role: 'student', is_active: true }), true);
  assert.equal(shouldSendFollowup({ role: 'admin', is_active: true }), false);
  assert.equal(shouldSendFollowup({ role: 'student', is_active: false }), false);
});

test('respects daily reminder opt-out while defaulting to enabled', () => {
  assert.equal(shouldSendFollowup({ role: 'student', notification_preferences: { daily_reminder: false } }), false);
  assert.equal(shouldSendFollowup({ role: 'student', notification_preferences: {} }), true);
});

test('follow-up notification contains a stable dedupe key', () => {
  const row = buildFollowupNotification({
    userId: 'student-1',
    type: 'STUDENT_INACTIVE',
    title: 'We saved your place',
    body: 'Come back to continue learning.',
    actionUrl: '/dashboard',
    dedupeKey: 'inactive:student-1:2026-12-07',
  });
  assert.equal(row.metadata.dedupe_key, 'inactive:student-1:2026-12-07');
  assert.equal(row.user_id, 'student-1');
});

test('weekly bucket is stable within a week and changes on Monday', () => {
  assert.equal(getWeeklyBucket(new Date('2026-12-08T10:00:00Z')), '2026-12-07');
  assert.equal(getWeeklyBucket(new Date('2026-12-13T10:00:00Z')), '2026-12-07');
  assert.equal(getWeeklyBucket(new Date('2026-12-14T10:00:00Z')), '2026-12-14');
});

test('respects a separate study recommendation opt-out', () => {
  assert.equal(shouldSendFollowup({
    role: 'student',
    is_active: true,
    notification_preferences: { study_recommendations: false },
  }, 'study_recommendations'), false);
  assert.equal(shouldSendFollowup({
    role: 'student',
    is_active: true,
    notification_preferences: {},
  }, 'study_recommendations'), true);
});

test('weekly bucket follows the Nigeria calendar across UTC midnight', () => {
  // Sunday 23:30 UTC is Monday 00:30 in Lagos.
  assert.equal(getWeeklyBucket(new Date('2026-12-13T23:30:00Z')), '2026-12-14');
  // Sunday evening in Lagos still belongs to the week that began Monday.
  assert.equal(getWeeklyBucket(new Date('2026-12-13T20:00:00Z')), '2026-12-07');
});
