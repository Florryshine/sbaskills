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
    characters: [{ id: 'actor-a', name: 'Ada', assetId: 'character:ada:1', assetKind: 'character', assetPath: 'character-animation-assets/ada.glb', assetBucket: 'character-animation-assets' }],
    props: [{ id: 'desk-a', name: 'Desk', assetId: 'prop:desk:1', assetKind: 'prop', assetPath: 'character-animation-assets/desk.glb', assetBucket: 'character-animation-assets' }],
    scenes: [{
      id: 'asset-scene',
      duration: 5,
      environment: { type: 'classroom', assetId: 'environment:class:1', assetPath: 'character-animation-assets/classroom.glb', assetBucket: 'character-animation-assets' },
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
  assert.equal(project.characters[0].assetPath, 'character-animation-assets/ada.glb');
  assert.equal(project.scenes[0].environment.assetPath, 'character-animation-assets/classroom.glb');
  assert.equal(project.props[0].assetBucket, 'character-animation-assets');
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


test('Three.js actor and prop containers preserve scene identity and transforms', () => {
  const threeRuntime = require('../lib/character-engine/three-runtime.js');
  class Group {
    constructor() {
      this.position = { x: 0, y: 0, z: 0, set(x, y, z) { this.x = x; this.y = y; this.z = z; } };
      this.rotation = { y: 0 };
      this.scale = { value: 1, setScalar(value) { this.value = value; } };
      this.userData = {};
      this.children = [];
    }
    add(child) { this.children.push(child); }
  }
  const THREE = { Group };
  const characterModel = { name: 'Ada model' };
  const actor = threeRuntime.createActorContainer(THREE, characterModel, { id: 'actor-1', name: 'Ada', x: -2, z: 1 });
  assert.equal(actor.userData.sbaAsset.kind, 'character');
  assert.equal(actor.children[0], characterModel);
  assert.deepEqual([actor.position.x, actor.position.y, actor.position.z], [-2, 0, 1]);
  threeRuntime.applyActorSceneState(actor, { x: 3, z: 2, facing: -1 });
  assert.deepEqual([actor.position.x, actor.position.z, actor.rotation.y], [3, 2, Math.PI]);

  const propModel = { name: 'Desk model' };
  const prop = threeRuntime.createPropContainer(THREE, propModel, { id: 'prop-1', name: 'Desk', x: 1, z: 4, rotationY: 0.5, instanceScale: 1.25 });
  assert.equal(prop.userData.sbaAsset.kind, 'prop');
  assert.equal(prop.children[0], propModel);
  assert.deepEqual([prop.position.x, prop.position.z, prop.rotation.y, prop.scale.value], [1, 4, 0.5, 1.25]);
});


test('timed expression cue is part of the canonical action contract', () => {
  const project = engine.normalizeProject({
    characters: [{ id: 'teacher1', name: 'Teacher' }],
    scenes: [{
      id: 'expression-scene',
      duration: 4,
      cast: [{ charId: 'teacher1', x: 0, z: 0, facing: 1 }],
      actions: [{ charId: 'teacher1', do: 'expression', expression: 'surprised', at: 1, dur: 2 }],
      camera: [{ do: 'shot', shot: 'wide', at: 0, dur: 4 }],
    }],
  });
  assert.equal(engine.validateProject(project).ok, true);
  const before = engine.evaluateScene(project, project.scenes[0], 0.5);
  const during = engine.evaluateScene(project, project.scenes[0], 1.5);
  assert.equal(before.cast[0].pose.expression, 'neutral');
  assert.equal(during.cast[0].pose.expression, 'surprised');
  assert.ok(during.cast[0].face.eyeOpen > 1);
});

test('humanoid rig mapper finds Mixamo bones and applies deterministic gesture poses', () => {
  const rigRuntime = require('../lib/character-engine/rig-animation.js');
  const makeBone = (name) => ({
    name,
    isBone: true,
    rotation: { x: 0, y: 0, z: 0, set(x, y, z) { this.x = x; this.y = y; this.z = z; } },
    position: { y: 0 },
  });
  const bones = [
    makeBone('mixamorig:Hips'),
    makeBone('mixamorig:Spine'),
    makeBone('mixamorig:Head'),
    makeBone('mixamorig:RightArm'),
    makeBone('mixamorig:RightForeArm'),
    makeBone('mixamorig:LeftArm'),
    makeBone('mixamorig:LeftForeArm'),
  ];
  const smileMesh = { isMesh: true, morphTargetDictionary: { mouthSmile: 0, eyeBlinkLeft: 1 }, morphTargetInfluences: [0, 0] };
  const model = { traverse(callback) { [...bones, smileMesh].forEach(callback); } };
  const controller = rigRuntime.createRigController(model, []);
  assert.ok(controller.rig.mappedBoneCount >= 5);
  rigRuntime.applyProceduralPose(controller, { armRLift: 1, armR: 1, armLLift: 0, armL: 0, walkPhase: -1, headNod: 0, headTilt: 0, lean: 0 }, 1);
  assert.notEqual(controller.rig.bones.rightUpperArm.rotation.z, 0);
  rigRuntime.applyMorphExpression(controller, 'happy', 0.4, 1);
  assert.equal(smileMesh.morphTargetInfluences[0], 0.65);
  assert.equal(smileMesh.morphTargetInfluences[1], 1);
});


test('walk and run cues stop their gait at the end of the cue', () => {
  const project = engine.normalizeProject({
    characters: [{ id: 'teacher1', name: 'Teacher' }],
    scenes: [{
      id: 'walk-scene',
      duration: 6,
      cast: [{ charId: 'teacher1', x: 0, z: 0, facing: 1 }],
      actions: [{ charId: 'teacher1', do: 'walk', from: 0, to: 2, at: 1, dur: 2 }],
      camera: [{ do: 'shot', shot: 'wide', at: 0, dur: 6 }],
    }],
  });
  const during = engine.evaluateScene(project, project.scenes[0], 2);
  const after = engine.evaluateScene(project, project.scenes[0], 4);
  assert.ok(during.cast[0].pose.walkPhase >= 0);
  assert.equal(after.cast[0].pose.walkPhase, -1);
  assert.equal(after.cast[0].x, 2);
});
