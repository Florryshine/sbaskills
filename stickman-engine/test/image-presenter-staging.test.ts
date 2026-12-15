import { describe, expect, test } from 'bun:test';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { stageImagePresenterAssets } from '../src/image-presenter/staging';

describe('Image Presenter render asset staging', () => {
  test('downloads acquired Supabase images into the Remotion public directory', async () => {
    const publicDir = await mkdtemp(path.join(tmpdir(), 'sba-presenter-stage-'));
    const bytes = Buffer.alloc(2048, 7);
    const calls = [];
    const storage = {
      from(bucket) {
        return {
          async download(objectPath) {
            calls.push({ bucket, objectPath });
            return { data: new Blob([bytes], { type: 'image/jpeg' }), error: null };
          },
        };
      },
    };
    try {
      const assets = await stageImagePresenterAssets({
        scenes: [{ type: 'single-image', image: {
          id: 'heart-image', mediaUrl: 'https://example.test/ignored.jpg',
          storageBucket: 'lesson-videos', storagePath: 'stickman-image-presenter/job/heart.jpg',
          mimeType: 'image/jpeg',
        } }],
      }, { publicDir, storage, supabaseUrl: 'https://project.supabase.co' });
      expect(calls).toEqual([{ bucket: 'lesson-videos', objectPath: 'stickman-image-presenter/job/heart.jpg' }]);
      expect(assets['heart-image'].localFile).toBe('images/presenter/heart-image.jpg');
      const saved = await readFile(path.join(publicDir, assets['heart-image'].localFile));
      expect(saved.equals(bytes)).toBe(true);
    } finally {
      await rm(publicDir, { recursive: true, force: true });
    }
  });

  test('recovers the Storage path from older projects that kept only the public URL', async () => {
    const publicDir = await mkdtemp(path.join(tmpdir(), 'sba-presenter-stage-'));
    let requested = '';
    const storage = { from: () => ({ download: async (objectPath) => {
      requested = objectPath;
      return { data: new Blob([Buffer.alloc(512, 3)]), error: null };
    } }) };
    try {
      const assets = await stageImagePresenterAssets({
        scenes: [{ type: 'diagram-explanation', image: {
          id: 'diagram', mediaUrl: 'https://project.supabase.co/storage/v1/object/public/lesson-videos/stickman-image-presenter/job/diagram.jpg',
        } }],
      }, { publicDir, storage, supabaseUrl: 'https://project.supabase.co' });
      expect(requested).toBe('stickman-image-presenter/job/diagram.jpg');
      expect(assets.diagram.localFile).toBe('images/presenter/diagram.jpg');
    } finally {
      await rm(publicDir, { recursive: true, force: true });
    }
  });

  test('keeps remote-only legacy assets on their existing URL path', async () => {
    const publicDir = await mkdtemp(path.join(tmpdir(), 'sba-presenter-stage-'));
    const storage = { from: () => { throw new Error('Storage must not be called'); } };
    try {
      const assets = await stageImagePresenterAssets({
        scenes: [{ type: 'single-image', image: { id: 'external', mediaUrl: 'https://images.example.test/a.jpg' } }],
      }, { publicDir, storage, supabaseUrl: 'https://project.supabase.co' });
      expect(assets.external).toBeUndefined();
    } finally {
      await rm(publicDir, { recursive: true, force: true });
    }
  });

  test('rejects object paths outside the Image Presenter storage prefix', async () => {
    const publicDir = await mkdtemp(path.join(tmpdir(), 'sba-presenter-stage-'));
    const storage = { from: () => ({ download: async () => ({ data: new Blob([Buffer.alloc(512)]), error: null }) }) };
    try {
      await expect(stageImagePresenterAssets({
        scenes: [{ type: 'single-image', image: { id: 'bad', storagePath: 'other-bucket/private.jpg' } }],
      }, { publicDir, storage, supabaseUrl: 'https://project.supabase.co' })).rejects.toThrow('Invalid Image Presenter storage path');
    } finally {
      await rm(publicDir, { recursive: true, force: true });
    }
  });
});
