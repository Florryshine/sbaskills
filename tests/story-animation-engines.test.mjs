import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';

const read=(path)=>readFileSync(new URL(path,import.meta.url),'utf8');

test('Stick Figure engine ships its original canvas rig and playable shot timeline',()=>{
  assert.match(read('../public/story-animation/stick-figure/chars.js'),/function drawStick/);
  assert.match(read('../public/story-animation/stick-figure/shots.js'),/const SHOTS = \[\]/);
  assert.match(read('../public/story-animation/stick-figure/main.js'),/window\.renderFrame = renderFrame/);
  assert.match(read('../public/story-animation/stick-figure/preview.js'),/requestAnimationFrame/);
  assert.match(read('../app/admin/stick-figure/page.js'),/StickFigureStudio/);
  assert.match(read('../components/story-animation/StickFigureStudio.jsx'),/preview\.html\?job=/);
});

test('Zach-style 3D engine includes procedural human rig, textures and inverse kinematics',()=>{
  assert.match(read('../remotion/story-animation/zach3d/human.js'),/export function makeHuman/);
  assert.match(read('../remotion/story-animation/zach3d/materials.js'),/export function materials/);
  assert.match(read('../remotion/story-animation/zach3d/textures.js'),/export function steelTextures/);
  assert.match(read('../remotion/story-animation/zach3d/anim.js'),/export function ikArm/);
  assert.match(read('../remotion/story-animation/Zach3DPreview.jsx'),/ikArm\(human/);
  assert.match(read('../remotion/Root.jsx'),/SBAZach3DPreview/);
});
