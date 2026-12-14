import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const require = createRequire(import.meta.url);
const { bundle } = require('@remotion/bundler');
const { selectComposition, renderMedia } = require('@remotion/renderer');
const engine = require('../lib/character-engine');

function makeTriangleGlb() {
  const positions = Buffer.alloc(36);
  [[-0.8, 0, 0], [0.8, 0, 0], [0, 1, 0]].forEach((point, index) => point.forEach((value, axis) => positions.writeFloatLE(value, index * 12 + axis * 4)));
  const indices = Buffer.alloc(6);
  [0, 1, 2].forEach((value, index) => indices.writeUInt16LE(value, index * 2));
  const binary = Buffer.concat([positions, indices, Buffer.alloc(2)]);
  const gltf = {
    asset: { version: '2.0', generator: 'SBA GLB render smoke test' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
    buffers: [{ byteLength: 42 }],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: 36, target: 34962 },
      { buffer: 0, byteOffset: 36, byteLength: 6, target: 34963 },
    ],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [-0.8, 0, 0], max: [0.8, 1, 0] },
      { bufferView: 1, componentType: 5123, count: 3, type: 'SCALAR' },
    ],
  };
  let json = Buffer.from(JSON.stringify(gltf));
  const jsonPadding = (4 - (json.length % 4)) % 4;
  json = Buffer.concat([json, Buffer.alloc(jsonPadding, 0x20)]);
  const binPadding = (4 - (binary.length % 4)) % 4;
  const bin = Buffer.concat([binary, Buffer.alloc(binPadding)]);
  const total = 12 + 8 + json.length + 8 + bin.length;
  const header = Buffer.alloc(12);
  header.write('glTF', 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(total, 8);
  const jsonHeader = Buffer.alloc(8);
  jsonHeader.writeUInt32LE(json.length, 0);
  jsonHeader.writeUInt32LE(0x4e4f534a, 4);
  const binHeader = Buffer.alloc(8);
  binHeader.writeUInt32LE(bin.length, 0);
  binHeader.writeUInt32LE(0x004e4942, 4);
  return Buffer.concat([header, jsonHeader, json, binHeader, bin]);
}

test('Three.js GLB composition renders a real H.264 MP4 from a staged GLB', async () => {
  const workspace = await fs.mkdtemp(path.join(os.tmpdir(), 'sba-character-3d-smoke-'));
  const publicDir = path.join(workspace, 'public');
  const bundleDir = path.join(workspace, 'bundle');
  const output = path.join(workspace, 'glb-smoke.mp4');
  try {
    await fs.mkdir(publicDir, { recursive: true });
    const sharedPublic = path.resolve('public');
    try { await fs.cp(sharedPublic, publicDir, { recursive: true }); } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    await fs.mkdir(path.join(publicDir, 'fixtures'), { recursive: true });
    await fs.writeFile(path.join(publicDir, 'fixtures', 'smoke.glb'), makeTriangleGlb());
    const project = engine.normalizeProject({
      title: 'SBA GLB render smoke',
      orientation: '16:9',
      resolution: '720p',
      characters: [{ id: 'glb-actor', name: 'GLB Smoke Actor', assetFile: 'fixtures/smoke.glb' }],
      scenes: [{
        id: 'glb-scene', duration: 2, environment: { type: 'classroom' },
        cast: [{ charId: 'glb-actor', x: 0, z: 0, facing: 1 }],
        actions: [],
        camera: [{ do: 'shot', shot: 'wide', at: 0, dur: 2, ease: 'linear' }],
        dialogue: [], props: [],
      }],
    });
    assert.equal(project.characters[0].assetFile, 'fixtures/smoke.glb', 'normalized project must retain staged GLB file references');
    const serveUrl = await bundle({
      entryPoint: path.resolve('remotion/index.js'),
      publicDir,
      outDir: bundleDir,
      onProgress: () => {},
    });
    const inputProps = { project, audioSrc: null };
    const composition = await selectComposition({ serveUrl, id: 'CharacterEngine3DVideo', inputProps });
    assert.equal(composition.width, project.width, 'Remotion composition must preserve the selected project width');
    assert.equal(composition.height, project.height, 'Remotion composition must preserve the selected project height');
    await renderMedia({
      composition, serveUrl, codec: 'h264', outputLocation: output, inputProps,
      concurrency: 1, imageFormat: 'jpeg', jpegQuality: 70,
      chromiumOptions: { gl: 'swangle' },
    });
    const stat = await fs.stat(output);
    assert.ok(stat.size > 5000, 'rendered MP4 should contain encoded frames');
    const duration = Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', output]).toString().trim());
    assert.ok(duration >= 1.9 && duration <= 2.2, 'rendered MP4 should preserve the 2-second project duration');
  } finally {
    await fs.rm(workspace, { recursive: true, force: true });
  }
});
