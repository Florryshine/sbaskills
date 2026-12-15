import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { stageCharacterAssets, collectAssets } = require('../lib/character-engine/stage-assets');

const glb = Buffer.concat([Buffer.from('glTF'), Buffer.alloc(16)]);

test('stages character, environment and prop GLBs into Remotion public files', async () => {
  const publicDir = await fs.mkdtemp(path.join(os.tmpdir(), 'sba-character-assets-'));
  const requested = [];
  const storage = { from: (bucket) => ({ download: async (key) => {
    requested.push([bucket, key]);
    return { data: new Blob([glb]), error: null };
  } }) };
  const project = {
    characters: [{ id: 'teacher', assetPath: 'character-animation-assets/teacher.glb' }],
    scenes: [{ environment: { assetPath: 'character-animation-assets/classroom.glb' }, props: [{ propId: 'book' }] }],
    props: [{ id: 'book', assetPath: 'character-animation-assets/book.glb' }],
  };
  try {
    const result = await stageCharacterAssets(project, { storage, publicDir });
    assert.equal(result.stagedCount, 3);
    assert.equal(result.project.characters[0].assetFile, 'character-assets/teacher.glb');
    assert.equal(result.project.scenes[0].environment.assetFile, 'character-assets/classroom.glb');
    assert.equal(result.project.props[0].assetFile, 'character-assets/book.glb');
    assert.equal(requested.length, 3);
    assert.equal((await fs.readFile(path.join(publicDir, 'character-assets/teacher.glb'))).subarray(0, 4).toString(), 'glTF');
  } finally { await fs.rm(publicDir, { recursive: true, force: true }); }
});

test('deduplicates repeated assets', () => {
  const assets = collectAssets({ characters: [{ assetPath: 'character-animation-assets/a.glb' }, { assetPath: 'character-animation-assets/a.glb' }], scenes: [] });
  assert.equal(assets.size, 1);
});

test('rejects paths outside the managed asset prefix', () => {
  assert.throws(() => collectAssets({ characters: [{ assetPath: '../private.glb' }] }), /Invalid character animation asset path/);
});


test('rejects assets from any bucket other than the private character bucket', () => {
  assert.throws(() => collectAssets({
    characters: [{ assetBucket: 'lesson-videos', assetPath: 'character-animation-assets/a.glb' }],
    scenes: [],
  }), /managed character-animation-assets bucket/);
});

test('rejects corrupt downloads', async () => {
  const publicDir = await fs.mkdtemp(path.join(os.tmpdir(), 'sba-character-assets-'));
  const storage = { from: () => ({ download: async () => ({ data: new Blob(['not a glb']), error: null }) }) };
  try {
    await assert.rejects(stageCharacterAssets({ characters: [{ assetPath: 'character-animation-assets/bad.glb' }] }, { storage, publicDir }), /not a valid GLB/);
  } finally { await fs.rm(publicDir, { recursive: true, force: true }); }
});
