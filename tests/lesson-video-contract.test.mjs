// tests/lesson-video-contract.test.mjs
// Lesson Video Engine contract tests (repo style: node --test).
// Covers: schema normalization + validation contracts, visual-selector
// policy, whiteboard DSL emission validity, and the architect fallback's
// refuse-to-fabricate behaviour.

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  normalizeLessonProject, validateLessonProject, SCENE_TYPES, lessonAspectSize,
} from '../lib/lesson-video/schema.js';
import {
  selectExecutor, selectExecutors, emitWhiteboardScript, buildProductionManifest, executorAllowList,
} from '../lib/lesson-video/visual-selector.js';
// scene-planner pulls the repo's LLM chain (groq/gemini SDKs); load it
// lazily so this contract test runs on a bare checkout without node_modules.
const loadArchitect = async () => (await import('../lib/lesson-video/scene-planner.js')).architectLessonPlan;

const minimalLesson = {
  title: 'How does the human heart pump blood?',
  topic: 'How does the human heart pump blood?',
  scenes: [
    { id: 's1', type: 'title', narration: 'In this lesson we learn about the heart.', title: { headline: 'THE HEART', subjectTag: 'Biology', badges: ['Heart', 'Blood'] } },
    { id: 's2', type: 'hook', narration: 'Why does your heart beat one hundred thousand times a day?', hook: { question: 'WHAT DOES IT DO?' } },
    { id: 's3', type: 'statement', narration: 'The heart is a muscular pump.', statement: { headline: 'A MUSCULAR PUMP', accentWord: 'pump' } },
    { id: 's4', type: 'diagram', narration: 'Blood flows from the heart to the lungs.', diagram: { nodes: [{ id: 'a', label: 'Heart', x: 200, y: 500 }, { id: 'b', label: 'Lungs', x: 700, y: 300 }], arrows: [{ from: 'a', to: 'b', label: 'blood' }] } },
    { id: 's5', type: 'character', narration: 'Imagine pushing water through a tube.', character: { concept: 'a hand pushing water through a tube' } },
    { id: 's6', type: 'recap', narration: 'Now you can explain the pump.', recap: { items: ['the heart is a pump', 'blood carries oxygen'] } },
    { id: 's7', type: 'outro', narration: 'That is the heart, explained simply.', outro: { headline: 'EXPLAINED SIMPLY' } },
  ],
};

test('schema: a valid lesson passes validation', () => {
  const project = normalizeLessonProject(minimalLesson);
  const problems = validateLessonProject(project);
  assert.deepEqual(problems, []);
  assert.equal(project.scenes.length, 7);
  assert.equal(SCENE_TYPES.length, 12);
});

test('schema: stat without a source is rejected (honesty rule)', () => {
  const withStat = {
    ...minimalLesson,
    scenes: [...minimalLesson.scenes.slice(0, 5), { id: 'st', type: 'stat', narration: 'It beats a lot.', stat: { number: '100000', headline: 'BEATS PER DAY' } }, ...minimalLesson.scenes.slice(5)],
  };
  const problems = validateLessonProject(normalizeLessonProject(withStat));
  assert.ok(problems.some((p) => p.includes('source')));
});

test('schema: consecutive duplicate scene types are rejected (pacing rule)', () => {
  const doubled = { ...minimalLesson, scenes: [...minimalLesson.scenes.slice(0, 3), { ...minimalLesson.scenes[2], id: 's3b' }, ...minimalLesson.scenes.slice(3)] };
  const problems = validateLessonProject(normalizeLessonProject(doubled));
  assert.ok(problems.some((p) => p.includes('pacing') || p.includes('consecutive')));
});

test('schema: lesson must open with title/hook and close with recap/outro', () => {
  const reversed = { ...minimalLesson, scenes: [...minimalLesson.scenes].reverse() };
  const problems = validateLessonProject(normalizeLessonProject(reversed));
  assert.ok(problems.some((p) => p.includes('open')));
});

test('selector: diagrams and equations route to whiteboard; others to native', () => {
  const project = normalizeLessonProject(minimalLesson);
  const allow = { native: true, whiteboard: true };
  const plan = selectExecutors(project, allow);
  const byId = Object.fromEntries(plan.selections.map((s) => [s.sceneId, s.executor]));
  assert.equal(byId.s4, 'whiteboard'); // diagram
  assert.equal(byId.s5, 'native'); // character
  assert.equal(byId.s1, 'native'); // title
  assert.equal(plan.summary.whiteboard, 1);
});

test('selector: absent executors degrade to native, never fail', () => {
  const project = normalizeLessonProject(minimalLesson);
  const allow = { native: true }; // whiteboard disabled
  const plan = selectExecutors(project, allow);
  assert.equal(plan.summary.whiteboard || 0, 0);
  assert.ok(plan.selections.every((s) => s.executor === 'native'));
});

test('selector: LVE_EXECUTORS env toggles the allow-list', () => {
  process.env.LVE_EXECUTORS = 'native,whiteboard';
  assert.equal(executorAllowList().whiteboard, true);
  delete process.env.LVE_EXECUTORS;
  assert.equal(executorAllowList().whiteboard, true);
  process.env.LVE_EXECUTORS = 'native';
  assert.ok(!executorAllowList().whiteboard);
  delete process.env.LVE_EXECUTORS;
});

test('whiteboard emission: diagram scenes produce valid DSL directives', () => {
  const project = normalizeLessonProject(minimalLesson);
  const { script, sceneIds } = emitWhiteboardScript(project, { native: true, whiteboard: true });
  assert.deepEqual(sceneIds, ['s4']);
  assert.ok(script.includes('scene diagram'));
  assert.ok(script.includes('narration:'));
  assert.ok(script.includes('arrow: from:200,500 to:700,300'));
  assert.ok(script.includes('text: Heart at: 200,500') || script.includes('text: Heart'));
});

test('production manifest: every scene carries an executor', () => {
  const project = normalizeLessonProject(minimalLesson);
  const manifest = buildProductionManifest(project, { native: true, whiteboard: true });
  assert.equal(manifest.scenes.length, 7);
  assert.ok(manifest.scenes.every((s) => ['native', 'whiteboard'].includes(s.executor)));
  assert.ok(manifest.whiteboardScript.length > 0);
});

test('architect: refuses to invent a lesson without researched concepts', async (t) => {
  let architectLessonPlan;
  try { architectLessonPlan = await loadArchitect(); }
  catch (e) {
    // Bare checkout without node_modules (the LLM chain needs the provider
    // SDKs). The repo CI runs with deps installed.
    return t.skip(`provider SDKs not installed: ${e.code || e.message}`);
  }
  assert.throws(() => architectLessonPlan({ topic: 'x', topicModel: { concepts: [] } }), /refusing/i);
  const built = architectLessonPlan({ topic: 'The heart', topicModel: { concepts: [
    { name: 'Pump', explanation: 'The heart pumps blood.', order: 1 },
    { name: 'Circuit', explanation: 'Blood circulates.', order: 2 },
  ] } });
  const problems = validateLessonProject(normalizeLessonProject(built));
  assert.deepEqual(problems, []);
});

test('aspect sizes map correctly', () => {
  assert.deepEqual(lessonAspectSize('16:9'), { width: 1920, height: 1080 });
  assert.deepEqual(lessonAspectSize('9:16'), { width: 1080, height: 1920 });
  assert.deepEqual(lessonAspectSize('1:1'), { width: 1080, height: 1080 });
});
