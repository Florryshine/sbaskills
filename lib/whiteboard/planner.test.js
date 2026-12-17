import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'bun:test';
import { inspectWhiteboardScript } from './planner';

function makeScene(index, count, includeImages = false) {
  const layout = index === 0 ? 'title' : index === count - 1 ? 'summary' : 'concept';
  const words = [
    'This', 'example', 'shows', 'how', 'the', 'main', 'idea', 'works', 'and', 'why',
    'each', 'stage', 'matters', 'for', 'understanding', 'the', 'complete', 'process',
    'with', 'careful', 'attention', 'to', 'the', 'important', 'details', 'that',
    'connect', 'the', 'different', 'parts', 'into', 'one', 'clear', 'explanation',
    'for', 'learners', 'who', 'need', 'to', 'understand', 'the', 'reasoning',
    'behind', 'the', 'result', 'before', 'moving', 'to', 'the', 'next', 'step',
  ];
  const narration = words.join(' ');
  const lines = [
    `scene ${layout}`,
    `heading: Teaching step ${index + 1}`,
    `narration: ${narration}`,
    'draw: physics.crate scale:0.8 sync:This example',
    'text: Main idea sync:idea works',
    'draw: physics.ball-rolling scale:0.65 sync:matters for',
    'bullet: Key result sync:careful attention',
    'arrow: from:300,500 to:900,500 label:relationship style:curved sync:important details',
    'draw: physics.crate scale:0.45 sync:parts into',
    'text: Learners connect the ideas sync:need to understand',
    'callout: The result follows sync:result before',
  ];
  if (includeImages) {
    lines.push('image: close up real world reference sync:This example');
  }
  return lines.join('\n');
}

function makeScript(durationSeconds, imageQueries = ['close up real world reference', 'second distinct reference image']) {
  const count = Math.ceil(durationSeconds / 24);
  const scenes = Array.from({ length: count }, (_, index) =>
    makeScene(index, count, index < imageQueries.length),
  );
  // Replace the two image queries independently so the validation can prove
  // it rejects repeated requests rather than merely counting image directives.
  let script = ['@title Duration test', '@subject physics', ...scenes].join('\n');
  for (let i = 0; i < imageQueries.length; i++) {
    script = script.replace('image: close up real world reference', 'image: ' + imageQueries[i]);
  }
  return script;
}

describe('Whiteboard duration and visual quality gates', () => {
  test.each([300, 480])('accepts a complete %i-second lesson with duration-scaled scenes', (duration) => {
    const result = inspectWhiteboardScript(makeScript(duration), duration);
    expect(result.issue).toBeNull();
    expect(result.parsed.scenes.length).toBe(Math.ceil(duration / 24));
  });


  test('nitrogen demo uses characters, multiple drawings and continuous synchronized actions', () => {
    const demo = readFileSync(new URL('../../whiteboard-engine/demos/nitrogen-visual-intelligence/script.txt', import.meta.url), 'utf8');
    const result = inspectWhiteboardScript(demo, 120);
    expect(result.issue).toBeNull();
    expect(result.parsed.scenes).toHaveLength(6);
    expect(result.parsed.scenes.some((scene) => scene.elements.some((element) => element.asset === 'general.teacher'))).toBe(true);
    expect(result.parsed.scenes.every((scene) => scene.elements.filter((element) => element.type === 'illustration').length >= 2)).toBe(true);
    expect(result.parsed.scenes.some((scene) => scene.elements.filter((element) => element.type === 'illustration').length >= 3)).toBe(true);
  });

  test('rejects a long lesson that repeats the same external image query', () => {
    const script = makeScript(300, ['same microscopy reference', 'same microscopy reference']);
    const result = inspectWhiteboardScript(script, 300);
    expect(result.parsed).toBeNull();
    expect(result.issue).toContain('distinct external reference image');
  });

  test('rejects a long lesson with too few scenes', () => {
    const script = makeScript(300).split(/\nscene /).slice(0, 7).join('\nscene ');
    const result = inspectWhiteboardScript(script, 300);
    expect(result.parsed).toBeNull();
    expect(result.issue).toContain('duration requires');
  });
});
