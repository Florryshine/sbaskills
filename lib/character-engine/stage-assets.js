// Stage project-referenced GLB assets into Remotion's public directory.
// Projects persist Storage object paths only; workers materialize them per render.
const fs = require('node:fs/promises');
const path = require('node:path');

const DEFAULT_BUCKET = 'character-animation-assets';
const ALLOWED_PREFIX = 'character-animation-assets/';

function collectAssets(project) {
  const found = new Map();
  const add = (owner, field = 'assetPath') => {
    const storagePath = owner && owner[field];
    if (!storagePath) return;
    const bucket = owner.assetBucket || DEFAULT_BUCKET;
    if (bucket !== DEFAULT_BUCKET) throw new Error('Character animation assets must use the managed character-animation-assets bucket.');
    if (typeof storagePath !== 'string' || !storagePath.startsWith(ALLOWED_PREFIX) || storagePath.includes('..') || storagePath.startsWith('/')) {
      throw new Error(`Invalid character animation asset path: ${String(storagePath)}`);
    }
    if (!storagePath.toLowerCase().endsWith('.glb')) throw new Error('Character animation assets must be self-contained GLB files.');
    found.set(`${bucket}:${storagePath}`, { bucket, storagePath });
  };
  (project.characters || []).forEach((character) => add(character));
  (project.scenes || []).forEach((scene) => {
    add(scene.environment || {});
    (scene.props || []).forEach((sceneProp) => {
      const descriptor = (project.props || []).find((item) => item.id === sceneProp.propId);
      if (descriptor) add(descriptor);
    });
  });
  return found;
}

async function stageCharacterAssets(project, { storage, publicDir }) {
  if (!storage || typeof storage.from !== 'function') throw new Error('Supabase Storage is required to stage 3D assets.');
  const assets = collectAssets(project);
  const staged = new Map();
  for (const asset of assets.values()) {
    const filename = path.basename(asset.storagePath);
    const relativeFile = `character-assets/${filename}`;
    const target = path.join(publicDir, relativeFile);
    await fs.mkdir(path.dirname(target), { recursive: true });
    const { data, error } = await storage.from(asset.bucket).download(asset.storagePath);
    if (error || !data) throw new Error(`Could not download 3D asset ${asset.storagePath}: ${error?.message || 'empty response'}`);
    const bytes = Buffer.from(await data.arrayBuffer());
    if (bytes.length < 12 || bytes.subarray(0, 4).toString() !== 'glTF') throw new Error(`Stored asset is not a valid GLB: ${asset.storagePath}`);
    await fs.writeFile(target, bytes);
    staged.set(`${asset.bucket}:${asset.storagePath}`, relativeFile);
  }
  const result = JSON.parse(JSON.stringify(project));
  const resolve = (owner) => {
    if (!owner?.assetPath) return;
    owner.assetFile = staged.get(`${owner.assetBucket || DEFAULT_BUCKET}:${owner.assetPath}`) || null;
  };
  (result.characters || []).forEach(resolve);
  (result.scenes || []).forEach((scene) => {
    resolve(scene.environment);
  });
  (result.props || []).forEach(resolve);
  return { project: result, stagedCount: staged.size };
}

module.exports = { collectAssets, stageCharacterAssets, DEFAULT_BUCKET, ALLOWED_PREFIX };
