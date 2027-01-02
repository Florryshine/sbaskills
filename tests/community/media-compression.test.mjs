import test from 'node:test';
import assert from 'node:assert/strict';
import {
  COMMUNITY_IMAGE_MAX_DIMENSION,
  COMMUNITY_IMAGE_WEBP_QUALITY,
  COMMUNITY_VOICE_BITRATE,
  getCommunityImageDimensions,
  isCompressibleCommunityImage,\n  isAnimatedCommunityImage,
} from '../../lib/community/media-compression.mjs';

test('resizes large photos without upscaling and preserves aspect ratio', () => {
  assert.deepEqual(getCommunityImageDimensions(4000, 2000), { width: 1280, height: 640 });
  assert.deepEqual(getCommunityImageDimensions(640, 480), { width: 640, height: 480 });
  assert.equal(COMMUNITY_IMAGE_MAX_DIMENSION, 1280);
});

test('only compresses still-photo formats; animated GIFs remain untouched', () => {
  for (const type of ['image/jpeg', 'image/png', 'image/webp', 'image/avif']) {
    assert.equal(isCompressibleCommunityImage({ type }), true);
  }
  assert.equal(isCompressibleCommunityImage({ type: 'image/gif' }), false);
  assert.equal(isCompressibleCommunityImage({ type: 'application/pdf' }), false);
});

test('preserves animated sticker formats while allowing static stickers to be compressed', async () => {
  const file = (type, content) => ({
    type,
    arrayBuffer: async () => new TextEncoder().encode(content).buffer,
  });
  assert.equal(await isAnimatedCommunityImage(file('image/gif', 'GIF89a')), true);
  assert.equal(await isAnimatedCommunityImage(file('image/png', 'PNG acTL animation')), true);
  assert.equal(await isAnimatedCommunityImage(file('image/webp', 'RIFF WEBP ANIM ANMF')), true);
  assert.equal(await isAnimatedCommunityImage(file('image/png', 'PNG IHDR IDAT IEND')), false);
  assert.equal(await isAnimatedCommunityImage(file('image/webp', 'RIFF WEBP VP8 ')), false);
});

test('uses aggressive but bounded image and voice compression targets', () => {
  assert.equal(COMMUNITY_IMAGE_WEBP_QUALITY, 0.48);
  assert.equal(COMMUNITY_VOICE_BITRATE, 20_000);
});
