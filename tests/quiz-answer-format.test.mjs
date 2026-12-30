import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveAnswerLetter, storedAnswer, isAnswerCorrect, formatAnswer } from '../lib/quizAnswerFormat.js';

const q = {
  id: 'q1',
  option_a: 'Mitosis', option_b: 'Photosynthesis', option_c: 'Respiration', option_d: 'Osmosis',
  correct_answer: 'b',
};
const qTextKey = { ...q, correct_answer: 'Photosynthesis' };

test('resolves letters in any casing or decoration', () => {
  assert.equal(resolveAnswerLetter(q, 'B'), 'b');
  assert.equal(resolveAnswerLetter(q, 'b'), 'b');
  assert.equal(resolveAnswerLetter(q, 'B. Photosynthesis'), 'b');
  assert.equal(resolveAnswerLetter(q, 'b)'), 'b');
});

test('resolves option text (as stored by /quizzes/[id]) back to its letter', () => {
  assert.equal(resolveAnswerLetter(q, 'Photosynthesis'), 'b');
  assert.equal(resolveAnswerLetter(q, ' photosynthesis '), 'b');
  assert.equal(resolveAnswerLetter(q, 'Nothing matches'), '');
});

test('handles a correct_answer stored as option text', () => {
  assert.equal(resolveAnswerLetter(qTextKey, qTextKey.correct_answer), 'b');
});

test('reads answers from either attempt shape', () => {
  assert.equal(storedAnswer({ q1: 'a' }, q, 0), 'a');
  assert.equal(storedAnswer({ 0: 'Mitosis' }, q, 0), 'Mitosis');
  assert.equal(storedAnswer({ '0': 'Mitosis' }, q, 0), 'Mitosis');
  assert.equal(storedAnswer({}, q, 0), undefined);
});

test('/quizzes/[id] text-keyed attempts now score correctly instead of all wrong', () => {
  const textAttempt = { 0: 'Photosynthesis', 1: 'Osmosis' };
  assert.equal(isAnswerCorrect(q, textAttempt, 0), true);
  assert.equal(isAnswerCorrect(q, { 0: 'Mitosis' }, 0), false);
  assert.equal(isAnswerCorrect(q, { 0: '' }, 0), false);
});

test('/quiz/[id] id-keyed letter attempts keep scoring correctly', () => {
  assert.equal(isAnswerCorrect(q, { q1: 'b' }, 0), true);
  assert.equal(isAnswerCorrect(q, { q1: 'B' }, 0), true);
  assert.equal(isAnswerCorrect(q, { q1: 'a' }, 0), false);
  assert.equal(isAnswerCorrect(q, { q1: 'Photosynthesis' }, 0), true);
});

test('formats a letter plus its option text', () => {
  assert.equal(formatAnswer(q, 'b'), 'B. Photosynthesis');
  assert.equal(formatAnswer(q, 'Photosynthesis'), 'B. Photosynthesis');
  assert.equal(formatAnswer(q, 'Unresolvable'), 'Unresolvable');
  assert.equal(formatAnswer(q, ''), '');
});
