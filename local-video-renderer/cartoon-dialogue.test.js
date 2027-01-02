import test from 'node:test';
import assert from 'node:assert/strict';
import { createDialogueTurns, separateCastMembers } from './cartoon-dialogue.js';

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

test('splits oversized turns and adds a listener response when only one speaker was scripted', () => {
  const longText = Array.from({ length: 33 }, (_, i) => `term${i + 1}`).join(' ');
  const turns = createDialogueTurns({ dialogueTurns: [{ speakerRef: 'a', text: longText }] }, ['a', 'b']);
  assert.equal(turns[0].text.split(/\s+/).length, 14);
  assert.match(turns[1].text, /continue/);
  assert.equal(turns[1].speakerRef, 'b');
  assert.equal(turns[2].text.split(/\s+/).length, 14);
  assert.equal(turns[2].speakerRef, 'a');
  assert.equal(turns[4].text.split(/\s+/).length, 5);
  const short = createDialogueTurns({ dialogueTurns: [{ speakerRef: 'a', text: 'The answer is photosynthesis.' }] }, ['a', 'b']);
  assert.equal(short[1].speakerRef, 'b');
  assert.match(short[1].text, /example/);
});

test('separates overlapping characters and shifts their timed choreography with them', () => {
  const cast = [{ ref: 'a', x: 300, y: 810 }, { ref: 'b', x: 350, y: 810 }];
  const beats = [{ ref: 'b', at: 1.5, x: 420, y: 810 }];
  const result = separateCastMembers(cast, beats);
  assert.ok(Math.abs(result.cast[0].x - result.cast[1].x) >= 180);
  assert.equal(result.cast[1].x, 760);
  assert.equal(result.beats[0].x, 830);
  assert.equal(cast[1].x, 350);
});

test('uses the full narration when generated dialogue turns omit lesson content', () => {
  const narration = 'Plants capture sunlight. Water enters through roots. Carbon dioxide enters through leaf pores. Chlorophyll absorbs light energy and helps make glucose.';
  const turns = createDialogueTurns({
    narration,
    dialogueTurns: [{ speakerRef: 'a', text: 'Plants capture sunlight.' }, { speakerRef: 'b', text: 'That is interesting.' }],
  }, ['a', 'b']);
  const spoken = turns.map((turn) => turn.text).join(' ').toLowerCase();
  for (const word of narration.toLowerCase().match(/[a-z]+/g)) {
    assert.ok(spoken.includes(word), `missing narration word: ${word}`);
  }
  assert.ok(turns.length >= 3);
  assert.ok(turns.every((turn) => turn.text.split(/\s+/).length <= 14));
});

test('detects omitted facts even when generated dialogue has the same word count', () => {
  const narration = 'Plants capture sunlight and water enters roots';
  const turns = createDialogueTurns({
    narration,
    dialogueTurns: [{ speakerRef: 'a', text: 'Plants capture sunlight and roots store water' }],
  }, ['a', 'b']);
  const spoken = turns.map((turn) => turn.text).join(' ').toLowerCase();
  for (const word of narration.toLowerCase().match(/[a-z]+/g)) assert.ok(spoken.includes(word), `missing narration word: ${word}`);
});

test('assigns the Nigerian female voice to Ada regardless of character order', async () => {
  const { voiceForCharacter } = await import('./cartoon-dialogue.js');
  assert.equal(voiceForCharacter({ ref: 'ada', name: 'Ada', presetKey: 'ada' }, 0), 'host_a');
  assert.equal(voiceForCharacter({ ref: 'tobi', name: 'Tobi', presetKey: 'tobi' }, 1), 'host_b');
});

test('honours an explicit character voice override before preset defaults', async () => {
  const { voiceForCharacter } = await import('./cartoon-dialogue.js');
  assert.equal(voiceForCharacter({ ref: 'x', presetKey: 'tobi', voice: 'host_a' }, 0), 'host_a');
});
