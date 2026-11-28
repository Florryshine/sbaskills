import test from 'node:test';
import assert from 'node:assert/strict';
import { countWords, splitWords, wordsFor } from './cartoon-timing.js';

test('splits narration on ordinary and repeated whitespace', () => {
  assert.deepEqual(splitWords('  Cells\nare\t the   building blocks. '), [
    'Cells', 'are', 'the', 'building', 'blocks.',
  ]);
  assert.equal(countWords('one two three'), 3);
});

test('returns no timing entries for empty narration', () => {
  assert.deepEqual(wordsFor('   ', 4), []);
});

test('creates one ordered timing interval per spoken word', () => {
  const words = wordsFor('The cell is alive!', 8.5);
  assert.equal(words.length, 4);
  assert.deepEqual(words.map((entry) => entry.word), ['The', 'cell', 'is', 'alive!']);
  assert.equal(words[0].start, 0.25);
  for (let index = 0; index < words.length; index += 1) {
    assert.ok(words[index].end > words[index].start);
    if (index > 0) assert.equal(words[index].start, words[index - 1].end);
  }
  assert.ok(words.at(-1).end <= 8.5);
});

test('keeps timings bounded for very short audio', () => {
  const words = wordsFor('Hello there friend', 0.2);
  assert.equal(words.length, 3);
  assert.ok(words.at(-1).end <= 0.2);
});

test('supports Unicode words and punctuation', () => {
  const words = wordsFor('Café, 水 and oxygen!', 5);
  assert.equal(words.length, 4);
  assert.ok(words.every((entry) => entry.end > entry.start));
});

test('keeps word timings relative to the audio after the composition lead-in', () => {
  const words = wordsFor('Audio starts after silence', 4, 0);
  assert.equal(words[0].start, 0);
  assert.ok(words.at(-1).end <= 4);
});
