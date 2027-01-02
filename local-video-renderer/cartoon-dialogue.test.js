import test from 'node:test';
import assert from 'node:assert/strict';
import { createDialogueTurns } from './cartoon-dialogue.js';

test('preserves explicit dialogue turns and enforces alternating speakers', () => {
  const turns = createDialogueTurns({ dialogueTurns: [
    { speakerRef: 'a', text: 'Explain this.' },
    { speakerRef: 'a', text: 'Here is the next point.' },
    { speakerRef: 'b', text: 'I have a question.' },
  ] }, ['a', 'b']);
  assert.deepEqual(turns.map((turn) => turn.speakerRef), ['a', 'b', 'a']);
});

test('splits legacy monologues into short alternating turns', () => {
  const narration = Array.from({ length: 42 }, (_, i) => `word${i + 1}`).join(' ');
  const turns = createDialogueTurns({ narration }, ['a', 'b']);
  assert.ok(turns.length >= 3);
  assert.deepEqual(turns.slice(0, 3).map((turn) => turn.speakerRef), ['a', 'b', 'a']);
  assert.ok(turns.every((turn) => turn.text.split(/\s+/).length <= 14));
});
