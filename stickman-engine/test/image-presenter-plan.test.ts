import { describe, expect, test } from 'bun:test';
import { planImagePresenter } from '../src/image-presenter/planner';

describe('Image Presenter planning', () => {
  test('a comparison lesson expands beyond two images using supporting visual beats', () => {
    const plan = planImagePresenter({
      topic: 'Plant cell vs animal cell',
      mode: 'two-image-comparison',
      visualBeats: [
        { title: 'Overview', narration: 'Plant and animal cells are both eukaryotic cells.', visualSubject: 'plant cell vs animal cell', visualRole: 'comparison' },
        { title: 'Shared parts', narration: 'Both have a nucleus and mitochondria.', visualSubject: 'nucleus', visualRole: 'supporting' },
        { title: 'Plant only', narration: 'Plant cells have a cell wall and chloroplasts.', visualSubject: 'chloroplast', visualRole: 'supporting' },
        { title: 'Summary', narration: 'So the cell wall and chloroplasts set plant cells apart.', visualSubject: 'cell summary diagram', visualRole: 'summary' },
      ],
    });
    expect(plan.scenes[0].layout).toBe('split');
    expect(plan.scenes[0].imageNeeds.length).toBe(2);
    const needs = plan.scenes.flatMap((s) => s.imageNeeds);
    expect(needs.length).toBeGreaterThanOrEqual(5); // 2 comparison images + 3 supporting visuals
    expect(new Set(needs.map((n) => n.searchQuery.toLowerCase())).size).toBeGreaterThan(2);
    const steps = plan.scenes.flatMap((s) => s.imageNeeds).filter((n) => n.role === 'step');
    expect(steps.length).toBe(3);
    for (const step of steps) expect((step.narration || '').trim().length).toBeGreaterThan(0);
  });

  test('every planned scene keeps its own narration text (no blank spoken beats)', () => {
    const plan = planImagePresenter({ topic: 'Photosynthesis', mode: 'single-image', script: 'Plants make food.\nThey use sunlight.\nOxygen is released.' });
    expect(plan.scenes.length).toBe(3);
    expect(plan.scenes.every((s) => s.narration.trim().length > 0)).toBe(true);
  });
});
