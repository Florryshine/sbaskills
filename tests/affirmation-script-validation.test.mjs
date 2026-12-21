import test from 'node:test';
import assert from 'node:assert/strict';
import { validateAffirmationScript } from '../lib/affirmationScriptValidation.mjs';

test('accepts a complete, distinct, first-person script for the requested count', () => {
  const script = {
    intro: 'Take a breath and repeat these words.',
    affirmations: [
      'I prepare for difficult questions with patience and focus.',
      'I can remain calm when an examination feels challenging.',
      'I learn from every correction and strengthen my understanding.',
      'I give each study session my full attention.',
      'I trust the preparation I build through consistent practice.',
    ],
  };
  assert.equal(validateAffirmationScript(script, 5), true);
});

test('rejects fewer affirmations than the user requested', () => {
  const script = { intro: 'Breathe and repeat.', affirmations: ['I stay focused.', 'I keep learning.', 'I prepare with care.'] };
  assert.equal(validateAffirmationScript(script, 8), false);
});

test('rejects duplicate affirmations even when the count is correct', () => {
  const repeated = 'I prepare with focus and confidence every day.';
  const script = { intro: 'Breathe and repeat.', affirmations: [repeated, repeated, repeated, repeated, repeated] };
  assert.equal(validateAffirmationScript(script, 5), false);
});

test('rejects generic starter copy that is unrelated to the submitted topic', () => {
  const script = {
    intro: 'Breathe and repeat.',
    affirmations: [
      'I WILL NOT FAIL.', 'I AM PREPARED FOR SUCCESS.', 'I AM CAPABLE OF SCORING 300+.',
      'I WILL STAY FOCUSED.', 'EVERY DAY, I AM GETTING BETTER.',
    ],
  };
  assert.equal(validateAffirmationScript(script, 5), false);
});
