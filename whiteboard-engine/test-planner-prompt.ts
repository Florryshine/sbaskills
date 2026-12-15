import { describe, expect, test } from 'bun:test';
import { buildPlannerPrompt } from './src/script/planner-prompt';

describe('Whiteboard planner DSL contract', () => {
  test('lists only parser-supported layouts and rejects overview aliases', () => {
    const prompt = buildPlannerPrompt('Forces and motion', 'physics', '', 120);
    expect(prompt).toContain('title, concept, diagram, list, equation, summary');
    expect(prompt).toContain('Never use overview');
  });

  test('shows exact arrow endpoints and sync syntax', () => {
    const prompt = buildPlannerPrompt('Forces and motion', 'physics', '', 120);
    expect(prompt).toContain('arrow: from:300,500 to:900,500 label:force style:curved sync:force points right');
    expect(prompt).toContain('first option MUST be from:x,y');
  });


  test('requires continuous board actions and supports instructional characters', () => {
    const prompt = buildPlannerPrompt('Nitrogen cycle', 'biology', '', 120);
    expect(prompt).toContain('fresh meaningful drawing or writing action every 6–8 spoken words');
    expect(prompt).toContain('general.teacher');
    expect(prompt).toContain('Multiple draw: and image: directives are encouraged');
  });

  test('exposes the nitrogen atom as a native illustration', () => {
    const prompt = buildPlannerPrompt('Nitrogen atom', 'chemistry', '', 120);
    expect(prompt).toContain('chemistry.bohr-nitrogen');
  });

  test('requires visual sync phrases to match the same scene narration', () => {
    const prompt = buildPlannerPrompt('Forces and motion', 'physics', '', 120);
    expect(prompt).toContain('The phrase must appear verbatim in that same narration');
  });
});
