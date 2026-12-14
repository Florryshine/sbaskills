import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

const BUCKET = 'lesson-videos';
const PREFIX = 'stickman-image-presenter/';

type PresenterAsset = {
  id: string;
  storageBucket?: string;
  storagePath?: string;
  localFile?: string;
  mediaUrl?: string;
  mimeType?: string;
};
type PresenterScene = {
  type?: string;
  image?: PresenterAsset;
  left?: { image?: PresenterAsset };
  right?: { image?: PresenterAsset };
  items?: Array<{ image?: PresenterAsset }>;
};
type PresenterProject = { scenes?: PresenterScene[] };
type StorageClient = {
  from(bucket: string): {
    download(path: string): Promise<{ data: Blob | null; error: { message: string } | null }>;
  };
};

function sceneAssets(project: PresenterProject) {
  const assets = new Map();
  for (const scene of project?.scenes || []) {
    const add = (asset?: PresenterAsset) => {
      if (asset?.id) assets.set(asset.id, asset);
    };
    if (scene.type === 'single-image' || scene.type === 'diagram-explanation') add(scene.image);
    else if (scene.type === 'two-image-comparison') {
      add(scene.left?.image);
      add(scene.right?.image);
    } else if (scene.type === 'multi-image-sequence') {
      for (const item of scene.items || []) add(item.image);
    }
  }
  return [...assets.values()];
}

function storagePathFor(asset: PresenterAsset, supabaseUrl?: string): string | null {
  const bucket = asset.storageBucket || BUCKET;
  if (bucket !== BUCKET) throw new Error(`Unsupported Image Presenter asset bucket: ${bucket}`);
  const explicit = asset.storagePath || asset.localFile;
  if (explicit) {
    if (!String(explicit).startsWith(PREFIX) || String(explicit).includes('..')) {
      throw new Error(`Invalid Image Presenter storage path for asset ${asset.id}`);
    }
    return String(explicit);
  }

  // Older projects stored only the public Supabase URL. Recover its object path
  // so legacy jobs can also render from local, deterministic files.
  if (asset.mediaUrl && supabaseUrl) {
    try {
      const media = new URL(asset.mediaUrl);
      const base = new URL(supabaseUrl);
      const prefix = `/storage/v1/object/public/${BUCKET}/`;
      if (media.protocol === 'https:' && media.host === base.host && media.pathname.startsWith(prefix)) {
        const recovered = decodeURIComponent(media.pathname.slice(prefix.length));
        if (recovered.startsWith(PREFIX) && !recovered.includes('..')) return recovered;
      }
    } catch { /* retain remote URL fallback for older externally-hosted assets */ }
  }
  return null;
}

/**
 * Download acquired Image Presenter images into the Remotion public directory.
 * This avoids relying on remote SVG <image> fetches during frame rendering.
 * Assets without a known SBA Storage object path retain their existing remote
 * URL fallback for backwards compatibility.
 */
export async function stageImagePresenterAssets(project: PresenterProject, { publicDir, storage, supabaseUrl }: { publicDir: string; storage: StorageClient; supabaseUrl?: string }): Promise<Record<string, { localFile: string }>> {
  if (!publicDir || !storage?.from) throw new Error('Image Presenter asset staging requires publicDir and Supabase Storage.');
  const output: Record<string, { localFile: string }> = {};
  const assets = sceneAssets(project);
  const destination = path.join(publicDir, 'images', 'presenter');
  await mkdir(destination, { recursive: true });

  for (const asset of assets) {
    const storagePath = storagePathFor(asset, supabaseUrl);
    if (!storagePath) continue;
    const { data, error } = await storage.from(BUCKET).download(storagePath);
    if (error || !data) throw new Error(`Could not stage Image Presenter image ${asset.id}: ${error?.message || 'empty Storage response'}`);
    const bytes = Buffer.from(await data.arrayBuffer());
    if (bytes.length < 100) throw new Error(`Image Presenter image ${asset.id} is empty or truncated.`);
    const mime = String(asset.mimeType || 'image/jpeg').toLowerCase();
    const ext = mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg';
    const safeId = String(asset.id).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 100);
    const fileName = `${safeId}.${ext}`;
    await writeFile(path.join(destination, fileName), bytes);
    output[asset.id] = { localFile: `images/presenter/${fileName}` };
  }
  return output;
}
