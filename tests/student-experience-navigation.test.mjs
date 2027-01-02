import test from 'node:test';
import assert from 'node:assert/strict';
import { STUDENT_UNIVERSES, STUDENT_DESTINATIONS, getStudentUniverse } from '../lib/studentExperience.js';

test('student universe selector lists every existing learning world exactly once', () => {
  assert.deepEqual(STUDENT_UNIVERSES.map((item) => item.href), [
    '/jamb', '/waec-neco', '/post-utme', '/university', '/ai-skills',
  ]);
  assert.equal(new Set(STUDENT_UNIVERSES.map((item) => item.id)).size, STUDENT_UNIVERSES.length);
});

test('student destinations are concise and have unique identifiers', () => {
  assert.deepEqual(STUDENT_DESTINATIONS.map((item) => item.id), [
    'learning', 'practice', 'community', 'games', 'tools', 'progress',
  ]);
  assert.equal(new Set(STUDENT_DESTINATIONS.map((item) => item.id)).size, STUDENT_DESTINATIONS.length);
  assert.ok(STUDENT_DESTINATIONS.every((item) => item.href.startsWith('/')));
});

test('AI bot is not presented as a completed student destination', () => {
  const labels = [...STUDENT_UNIVERSES, ...STUDENT_DESTINATIONS].map((item) => item.title.toLowerCase());
  assert.equal(labels.some((label) => label.includes('bot') || label.includes('study sir')), false);
});

test('unknown universe identifiers return null', () => {
  assert.equal(getStudentUniverse('not-a-universe'), null);
  assert.equal(getStudentUniverse('jamb')?.href, '/jamb');
});
