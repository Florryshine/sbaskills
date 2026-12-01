import test from 'node:test';
import assert from 'node:assert/strict';
import { planStoryScenes, sentenceList } from './story-director.js';

test('splits narration into sentence-sized scenes', () => {
  assert.deepEqual(sentenceList('A child reads. The teacher smiles!'), ['A child reads.', 'The teacher smiles!']);
});

test('creates a scene for each narration sentence', () => {
  const plan = planStoryScenes('A teacher entered the classroom. The students opened their books.');
  assert.equal(plan.scenes.length, 2);
  assert.equal(plan.scenes[0].environment, 'classroom');
  assert.ok(plan.scenes[0].characters.includes('teacher'));
  assert.ok(plan.scenes[1].props.includes('book'));
});

test('maps story events to character and camera directions', () => {
  const plan = planStoryScenes('Suddenly, the boy fell. The teacher explained the important lesson.');
  assert.equal(plan.scenes[0].characterDirection.action, 'surprised');
  assert.equal(plan.scenes[0].camera.shot, 'action');
  assert.equal(plan.scenes[1].characterDirection.action, 'emphasize');
});

test('uses supplied narration duration and keeps scene timing contiguous', () => {
  const plan = planStoryScenes('A child reads a book. A teacher explains the lesson.', { durationSeconds: 24 });
  assert.equal(plan.durationSeconds, 24);
  assert.equal(plan.scenes[0].start, 0);
  assert.equal(plan.scenes.at(-1).end, 24);
  assert.equal(plan.characterCues.length, 2);
  assert.equal(plan.characterCues[0].start, plan.scenes[0].start);
  assert.equal(plan.characterCues[1].end, plan.scenes[1].end);
});

test('returns a useful empty plan for blank narration', () => {
  const plan = planStoryScenes('  ');
  assert.equal(plan.scenes.length, 0);
  assert.ok(plan.reviewNotes.length);
});

test('flags scenes whose setting or visual assets need human review', () => {
  const plan = planStoryScenes('A mysterious idea changed everything.');
  assert.equal(plan.scenes[0].needsReview, true);
  assert.ok(plan.reviewNotes.some((note) => note.includes('missing or uncertain')));
});
