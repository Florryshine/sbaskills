import test from 'node:test';
import assert from 'node:assert/strict';
import { repairWhiteboardStructure } from './structureRecovery.mjs';

const sentenceA = 'The human skeleton supports the body and protects several delicate organs from damage during everyday movement and physical activity.';
const sentenceB = 'Its bones also provide attachment points for muscles which work together to produce controlled movement across different joints.';
const sentenceC = 'The skull protects the brain while the rib cage surrounds the heart and lungs inside the chest cavity.';
const sentenceD = 'Together these structures help maintain posture and allow the body to move safely through many different activities.';
function longScene(layout, first, second) {
  return [
    'scene ' + layout,
    'heading: ' + (layout === 'title' ? 'Why the skeleton matters' : 'The key takeaway'),
    'narration: ' + first + ' ' + second,
    'draw: anatomy.skeleton word:0',
    'text: ' + first.split(' ').slice(0, 3).join(' ') + ' word:0',
    'draw: anatomy.skull word:' + first.split(/\s+/).length,
  ].join('\n');
}

test('inserts missing title and subject headers without changing narration', () => {
  const input = 'scene title\nheading: Topic\nnarration: ' + sentenceA + '\ndraw: anatomy.skeleton word:0';
  const result = repairWhiteboardStructure(input, { topic: 'Skeletal System', subject: 'biology', targetDurationSeconds: 30 });
  assert.match(result.script, /^@title Skeletal System/m);
  assert.match(result.script, /^@subject biology/m);
  assert.ok(result.script.includes(sentenceA));
  assert.ok(result.repairs.some((r) => r.type === 'insert-title-header'));
});

test('splits long scenes at sentence boundaries to meet duration minimum', () => {
  const input = [
    '@title Skeletal System',
    '@subject biology',
    longScene('title', sentenceA, sentenceB),
    longScene('summary', sentenceC, sentenceD),
  ].join('\n\n');
  const result = repairWhiteboardStructure(input, { topic: 'Skeletal System', subject: 'biology', targetDurationSeconds: 120 });
  const scenes = result.script.match(/^scene\s+/gm) || [];
  assert.equal(scenes.length, 4);
  assert.match(result.script, /^scene title/m);
  assert.match(result.script, /^scene summary/m);
  assert.ok(result.repairs.some((r) => r.type === 'split-long-scene-at-sentence-boundary'));
});

test('keeps synced visual elements in the half containing their narration phrase', () => {
  const input = [
    '@title Lesson',
    '@subject biology',
    'scene title',
    'narration: ' + sentenceC + ' ' + sentenceD,
    'draw: anatomy.skeleton sync:"skull protects the brain"',
    'draw: anatomy.skull sync:"Together these structures"',
    'scene summary',
    'narration: ' + sentenceC,
    'draw: anatomy.skull word:0',
  ].join('\n');
  const result = repairWhiteboardStructure(input, { topic: 'Lesson', subject: 'biology', targetDurationSeconds: 120 });
  const blocks = result.script.split(/(?=^scene\s+)/m).filter((part) => /^scene\s+/m.test(part));
  assert.ok(blocks.length >= 2);
  assert.ok(blocks[0].includes('draw: anatomy.skeleton'));
  assert.ok(blocks.some((part) => part.includes('draw: anatomy.skull sync:"Together these structures"')));
});

test('does not fabricate scenes when there are no safe sentence/visual split points', () => {
  const input = '@title Lesson\n@subject biology\nscene title\nnarration: A short explanation.\ntext: A short explanation word:0\nscene summary\nnarration: A short ending.\ntext: A short ending word:0';
  const result = repairWhiteboardStructure(input, { topic: 'Lesson', subject: 'biology', targetDurationSeconds: 120 });
  assert.match(result.script, /scene title/);
  assert.ok(result.unresolved.some((issue) => issue.includes('no further narration-safe split')));
});

test('does not merge excess scenes and reports the duration mismatch', () => {
  const scenes = Array.from({ length: 9 }, (_, i) =>
    'scene ' + (i === 0 ? 'title' : i === 8 ? 'summary' : 'concept') +
    '\nnarration: A brief explanation for scene number ' + i + '.' +
    '\ntext: explanation word:0'
  );
  const input = '@title Lesson\n@subject biology\n' + scenes.join('\n');
  const result = repairWhiteboardStructure(input, { topic: 'Lesson', subject: 'biology', targetDurationSeconds: 120 });
  assert.equal((result.script.match(/^scene\s+/gm) || []).length, 9);
  assert.ok(result.unresolved.some((issue) => issue.includes('maximum for this duration')));
});

test('uses a supported fallback subject and leaves empty input unchanged', () => {
  const empty = repairWhiteboardStructure('', { targetDurationSeconds: 120 });
  assert.equal(empty.script, '');
  const result = repairWhiteboardStructure('scene title\nnarration: A topic.\ntext: A topic word:0', { topic: 'A topic', subject: 'arts', targetDurationSeconds: 30 });
  assert.match(result.script, /@subject general/);
  const mismatch = repairWhiteboardStructure('@title Lesson\\n@subject physics\\nscene title\\nnarration: A topic.\\ntext: A topic word:0', { topic: 'Lesson', subject: 'biology', targetDurationSeconds: 30 });
  assert.match(mismatch.script, /@subject biology/);
});
