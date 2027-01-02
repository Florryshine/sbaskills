import test from 'node:test';
import assert from 'node:assert/strict';
import { createOfflineQuestionSnapshot, parseOfflineQuestionSnapshot, OFFLINE_QUESTION_CACHE_LIMIT } from '../lib/pwa/offline-question-cache.js';

test('offline question snapshots preserve filters and cap stored questions', () => {
  const questions = Array.from({ length: OFFLINE_QUESTION_CACHE_LIMIT + 20 }, (_, id) => ({ id }));
  const snapshot = createOfflineQuestionSnapshot(questions, { subject: 'Chemistry', year: '2024' });
  assert.equal(snapshot.questions.length, OFFLINE_QUESTION_CACHE_LIMIT);
  assert.equal(snapshot.filters.subject, 'Chemistry');
  assert.equal(snapshot.filters.year, '2024');
  assert.ok(snapshot.savedAt);
});

test('offline question snapshot parser rejects corrupt and unsupported data', () => {
  assert.equal(parseOfflineQuestionSnapshot('{bad json'), null);
  assert.equal(parseOfflineQuestionSnapshot(JSON.stringify({ version: 2, questions: [] })), null);
  assert.equal(parseOfflineQuestionSnapshot(JSON.stringify({ version: 1, questions: 'not-an-array' })), null);
});

test('offline question snapshot parser accepts valid stored data', () => {
  const saved = createOfflineQuestionSnapshot([{ id: 'q1' }], { examType: 'JAMB' });
  const restored = parseOfflineQuestionSnapshot(JSON.stringify(saved));
  assert.equal(restored.questions[0].id, 'q1');
  assert.equal(restored.filters.examType, 'JAMB');
});
