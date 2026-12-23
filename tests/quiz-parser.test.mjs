import test from 'node:test';
import assert from 'node:assert/strict';
import { parseQuizObjects } from '../lib/quizParser.js';

const validQuestion = {
  question: 'Which process releases energy from glucose?',
  option_a: 'Photosynthesis',
  option_b: 'Respiration',
  option_c: 'Transpiration',
  option_d: 'Diffusion',
  correct_answer: 'B',
};

test('parses optional subject, syllabus topic, and difficulty metadata', () => {
  const result = parseQuizObjects([{
    ...validQuestion,
    subject: 'Biology',
    topic: 'Cellular Respiration',
    difficulty: '4',
  }]);

  assert.equal(result.skipped.length, 0);
  assert.equal(result.questions.length, 1);
  assert.equal(result.questions[0].subject, 'Biology');
  assert.equal(result.questions[0].topic, 'Cellular Respiration');
  assert.equal(result.questions[0].difficulty, 4);
});

test('keeps legacy uploads valid when optional syllabus metadata is absent', () => {
  const result = parseQuizObjects([validQuestion]);

  assert.equal(result.skipped.length, 0);
  assert.equal(result.questions[0].subject, null);
  assert.equal(result.questions[0].topic, null);
  assert.equal(result.questions[0].difficulty, null);
});

test('rejects out-of-range difficulty metadata without rejecting the question', () => {
  const result = parseQuizObjects([{ ...validQuestion, subject: 'Biology', topic: 'Cell', difficulty: '9' }]);

  assert.equal(result.skipped.length, 0);
  assert.equal(result.questions[0].difficulty, null);
  assert.equal(result.questions[0].subject, 'Biology');
  assert.equal(result.questions[0].topic, 'Cell');
});
