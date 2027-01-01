import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('auto-video API dispatches to the repository default branch and validates the engine', () => {
  const route = read('../app/api/admin/auto-video/route.js');
  assert.match(route, /GITHUB_BRANCH\s*\|\|\s*['"]master['"]/);
  assert.match(route, /ENGINES = new Set\(\['story',\s*'stick',\s*'zach',\s*'motion'\]\)/);
  assert.match(route, /invalid engine/i);
});

test('manual workflow exposes the selected renderer engine', () => {
  const workflow = read('../.github/workflows/auto-story-video.yml');
  assert.match(workflow, /engine:/);
  assert.match(workflow, /ENGINE:\s*\$\{\{\s*inputs\.engine\s*\}\}/);
});

test('auto-story selects the matching Remotion composition', () => {
  const script = read('../scripts/auto-story.mjs');
  assert.match(script, /ENGINE/);
  assert.match(script, /SBAStickFigure/);
  assert.match(script, /SBAStoryAnimation/);
});

test('Stick Figure narration rendering tolerates absent narration and themes', () => {
  const component = read('../remotion/story-animation/StickFigureVideo.jsx');
  assert.match(component, /String\(scene\.narration\s*\|\|\s*['"]{2}\)/);
  assert.match(component, /project\.theme\?\.accent/);
});
