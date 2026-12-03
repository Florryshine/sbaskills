import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const engine = require('../lib/character-engine');

test('canonical default project is valid and has stable output dimensions', () => {
  const project = engine.sampleProject();
  const result = engine.validateProject(project);
  assert.equal(result.ok, true, result.errors.join('\n'));
  const landscape = engine.normalizeProject({ orientation: '16:9', resolution: '1080p' });
  const portrait = engine.normalizeProject({ orientation: '9:16', resolution: '720p' });
  assert.deepEqual([landscape.width, landscape.height], [1920, 1080]);
  assert.deepEqual([portrait.width, portrait.height], [720, 1280]);
  assert.equal(engine.projectDuration(project), 13);
});

test('script parser produces a valid multi-character scene with timed actions and camera shots', () => {
  const parsed = engine.parseScript(`
SCENE 1:
Duration: 8 seconds.
Environment: classroom.
Characters: Teacher, Ada.
0-4 seconds:
Wide camera shot.
Teacher waves.
4-8 seconds:
Close-up camera shot.
Ada nods.
`);
  assert.equal(parsed.project.scenes.length, 1);
  assert.equal(parsed.project.characters.length, 2);
  assert.equal(parsed.project.scenes[0].actions.length, 2);
  assert.equal(parsed.project.scenes[0].camera.length, 2);
  assert.equal(parsed.validationErrors.length, 0, parsed.validationErrors.join('\n'));
});

test('scene resolver evaluates characters and a real camera state deterministically', () => {
  const project = engine.sampleProject();
  const scene = project.scenes[0];
  const first = engine.evaluateScene(project, scene, 1.0);
  const second = engine.evaluateScene(project, scene, 1.0);
  assert.equal(first.cast.length, 2);
  assert.ok(first.camera.pos && first.camera.target);
  assert.deepEqual(first, second);
  assert.ok(Number.isFinite(first.cast[0].pose.armR));
  assert.ok(first.cast[0].face);
});

test('camera solver returns finite poses for supported shots', () => {
  const project = engine.sampleProject();
  const scene = project.scenes[0];
  for (const shot of ['wide', 'medium', 'closeUp', 'extremeCloseUp', 'overShoulder', 'highAngle', 'lowAngle', 'twoShot']) {
    const state = engine.solveCamera({ ...scene, camera: [{ do: 'shot', shot, at: 0, dur: 4 }] }, 1, scene.cast, {});
    for (const value of Object.values(state.pos)) assert.ok(Number.isFinite(value), shot);
    for (const value of Object.values(state.target)) assert.ok(Number.isFinite(value), shot);
  }
});
