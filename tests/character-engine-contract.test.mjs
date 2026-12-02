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


test('canonical project contract stores reusable environment, character and prop asset references', () => {
  const project = engine.normalizeProject({
    characters: [{ id: 'actor-a', name: 'Ada', assetId: 'character:ada:1', assetKind: 'character' }],
    props: [{ id: 'desk-a', name: 'Desk', assetId: 'prop:desk:1', assetKind: 'prop' }],
    scenes: [{
      id: 'asset-scene',
      duration: 5,
      environment: { type: 'classroom', assetId: 'environment:class:1' },
      cast: [{ charId: 'actor-a', x: 1.5, z: 0, facing: 1 }],
      props: [{ propId: 'desk-a', x: 0, y: 0, z: 2, rotationY: 0.4, scale: 1.2 }],
      actions: [],
      camera: [{ do: 'shot', shot: 'wide', at: 0, dur: 5 }],
    }],
  });
  const validation = engine.validateProject(project);
  assert.equal(validation.ok, true, validation.errors.join('\\n'));
  assert.equal(project.scenes[0].environment.assetId, 'environment:class:1');
  assert.equal(project.scenes[0].props[0].propId, 'desk-a');
  assert.equal(project.characters[0].assetId, 'character:ada:1');
});

test('GLTF inspector extracts rig, mesh, morph target and animation metadata', () => {
  const threeRuntime = require('../lib/character-engine/three-runtime.js');
  const nodes = [
    { isBone: true, name: 'Hips' },
    { isBone: true, name: 'Head' },
    { isMesh: true, name: 'Body', morphTargetDictionary: { BlinkLeft: 0, BlinkRight: 1 } },
    { isMesh: true, name: 'Eyes', morphTargetDictionary: { Smile: 2 } },
  ];
  const model = { traverse(callback) { nodes.forEach(callback); } };
  const metadata = threeRuntime.inspectGLTFModel(model, [{ name: 'Idle', duration: 2, tracks: [{}, {}] }]);
  assert.deepEqual(metadata.bones, ['Hips', 'Head']);
  assert.deepEqual(metadata.meshes, ['Body', 'Eyes']);
  assert.deepEqual(metadata.morphTargets, ['BlinkLeft', 'BlinkRight', 'Smile']);
  assert.equal(metadata.hasSkeleton, true);
  assert.equal(metadata.hasMorphTargets, true);
  assert.equal(metadata.animationClips[0].name, 'Idle');
  assert.equal(metadata.animationClips[0].tracks, 2);
});
