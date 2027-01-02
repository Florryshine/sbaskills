import test from 'node:test';
import assert from 'node:assert/strict';
import { COMMUNITY_STICKERS, getLatestMessageIds } from '../../lib/community/shared.js';

test('only the two newest message ids are selected even when input is unordered', () => {
  const ids = getLatestMessageIds([{ id: 8 }, { id: 2 }, { id: 9 }, { id: 4 }], 2);
  assert.deepEqual([...ids], [8, 9]);
});

test('latest-message selection handles empty input and zero limit', () => {
  assert.deepEqual([...getLatestMessageIds([], 2)], []);
  assert.deepEqual([...getLatestMessageIds([{ id: 1 }], 0)], []);
});

test('Community stickers remain lightweight text emoji with the requested meanings', () => {
  assert.deepEqual(COMMUNITY_STICKERS.map(({ label }) => label), [
    'I have a question', "I don't understand", 'Good', 'I understand',
    'Clapping', 'Fire', 'Happy', 'Laugh',
  ]);
  assert.ok(COMMUNITY_STICKERS.every(({ emoji }) => typeof emoji === 'string' && emoji.length > 0));
});
