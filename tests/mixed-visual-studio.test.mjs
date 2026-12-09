import test from 'node:test';
import assert from 'node:assert/strict';
import { buildMixedVisualPlan, MIXED_VISUAL_ENGINES } from '../lib/mixed-visual-studio/orchestrator.mjs';

const segment = (id, engine, extra = {}) => ({
  id, title: id, narration: `Explain ${id}`, durationSeconds: 8, engine, ...extra,
});

test('Mixed Visual Studio accepts a multi-engine sequence and preserves its order', () => {
  const plan = buildMixedVisualPlan({
    topic: 'How the human heart works',
    segments: [
      segment('intro', 'stick-figure'),
      segment('mechanism', 'zach-3d', { templateId: 'breakdown' }),
      segment('summary', 'story-motion', { templateId: 'minimalistic-graphics' }),
    ],
  });
  assert.equal(plan.status, 'planned');
  assert.deepEqual(plan.segments.map((item) => item.id), ['intro', 'mechanism', 'summary']);
  assert.deepEqual([...new Set(plan.segments.map((item) => item.engine))], ['stick-figure', 'zach-3d', 'story-motion']);
  assert.equal(plan.totalDurationSeconds, 24);
});

test('Mixed Visual Studio rejects a single-engine sequence because it is not mixed', () => {
  assert.throws(() => buildMixedVisualPlan({
    topic: 'A topic',
    segments: [segment('one', 'story-motion'), segment('two', 'story-motion')],
  }), /at least two different engines/i);
});

test('template assignment must match the selected engine', () => {
  assert.throws(() => buildMixedVisualPlan({
    topic: 'A topic',
    segments: [segment('one', 'story-motion', { templateId: 'minecraft' }), segment('two', 'zach-3d')],
  }), /not compatible/i);
});

test('unknown engines, templates, missing narration and invalid durations are rejected', () => {
  const base = [segment('one', 'story-motion'), segment('two', 'zach-3d')];
  assert.throws(() => buildMixedVisualPlan({ topic: 'Topic', segments: [segment('one', 'whiteboard'), segment('two', 'zach-3d')] }), /unsupported engine/i);
  assert.throws(() => buildMixedVisualPlan({ topic: 'Topic', segments: [segment('one', 'story-motion', { templateId: 'unknown' }), segment('two', 'zach-3d')] }), /unknown template/i);
  assert.throws(() => buildMixedVisualPlan({ topic: 'Topic', segments: [segment('one', 'story-motion', { narration: ' ' }), base[1]] }), /narration/i);
  assert.throws(() => buildMixedVisualPlan({ topic: 'Topic', segments: [segment('one', 'story-motion', { durationSeconds: 0 }), base[1]] }), /duration/i);
});

test('plan explicitly records production readiness and never routes through Whiteboard', () => {
  const plan = buildMixedVisualPlan({
    topic: 'A topic',
    segments: [segment('one', 'stick-figure'), segment('two', 'zach-3d')],
  });
  assert.equal(plan.productionReady, false);
  assert.equal(plan.renderable, false);
  assert.ok(plan.segments.every((item) => item.engine !== 'whiteboard'));
  assert.equal(MIXED_VISUAL_ENGINES.whiteboard, undefined);
});

test('Mixed Visual Studio is independently routed in the admin sidebar', () => {
  const { existsSync, readFileSync } = require('node:fs');
  const { fileURLToPath } = require('node:url');
  const { dirname, resolve } = require('node:path');
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  assert.equal(existsSync(resolve(root, 'app/admin/mixed-visual-studio/page.js')), true);
  assert.match(readFileSync(resolve(root, 'components/AdminSidebar.js'), 'utf8'), /\/admin\/mixed-visual-studio/);
});
