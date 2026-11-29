import { describe, expect, test } from 'bun:test';
import { parseScript } from './src/script/parser';
import { normalizeWhiteboardDsl } from './src/script/normalize';

describe('Whiteboard DSL recovery', () => {
  test('maps common unsupported layout aliases to supported layouts', () => {
    const input = [
      '@title Motion',
      '@subject physics',
      'scene title',
      'narration: Motion describes a change in position.',
      'scene overview',
      'narration: We can describe motion using distance and time.',
      'scene conclusion',
      'narration: Motion tells us how position changes.',
    ].join('\n');

    const result = normalizeWhiteboardDsl(input);
    expect(result.script).toContain('scene concept');
    expect(result.script).toContain('scene summary');
    expect(result.repairs).toHaveLength(2);
    expect(() => parseScript(result.script)).not.toThrow();
  });

  test('converts a malformed arrow to a callout when it has recoverable label text', () => {
    const input = [
      '@title Forces',
      '@subject physics',
      'scene title',
      'narration: A force can change how an object moves.',
      'scene diagram',
      'narration: The direction of a force matters.',
      'arrow: label:direction sync:direction of a force',
      'scene summary',
      'narration: Forces can change motion.',
    ].join('\n');

    const result = normalizeWhiteboardDsl(input);
    expect(result.script).toContain('callout: direction sync:direction of a force');
    expect(result.repairs.some((repair) => repair.type === 'arrow-to-callout')).toBe(true);
    expect(() => parseScript(result.script)).not.toThrow();
  });

  test('drops malformed arrows without guessing coordinates', () => {
    const input = [
      '@title Forces',
      '@subject physics',
      'scene title',
      'narration: A force can change motion.',
      'scene diagram',
      'narration: Forces can act in different directions.',
      'arrow: label:force',
      'scene summary',
      'narration: Direction is part of a force description.',
    ].join('\n');

    const result = normalizeWhiteboardDsl(input);
    expect(result.script).toContain('omitted malformed arrow');
    expect(result.repairs.some((repair) => repair.type === 'dropped-malformed-arrow')).toBe(true);
    expect(() => parseScript(result.script)).not.toThrow();
  });

  test('keeps valid arrows unchanged', () => {
    const input = [
      '@title Forces',
      '@subject physics',
      'scene title',
      'narration: A force can change motion.',
      'scene diagram',
      'narration: The force points to the right.',
      'arrow: from:300,500 to:900,500 sync:points to the right',
      'scene summary',
      'narration: Direction matters.',
    ].join('\n');

    const result = normalizeWhiteboardDsl(input);
    expect(result.script).toContain('arrow: from:300,500 to:900,500');
    expect(result.repairs).toHaveLength(0);
    expect(() => parseScript(result.script)).not.toThrow();
  });
});
