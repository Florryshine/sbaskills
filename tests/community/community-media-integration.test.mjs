import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = (path) => readFile(new URL(path, import.meta.url), 'utf8');

test('Community compresses still images before requesting their upload URL', async () => {
  const composer = await read('../../components/community/Composer.js');
  assert.match(composer, /const file = await compressCommunityImage\(originalFile\)/);
  assert.ok(composer.indexOf('compressCommunityImage(originalFile)') < composer.indexOf('uploadCommunityFile({ communityId: community.id, file'));
  assert.match(composer, /startCompressedVoiceRecording\(\)/);
});

test('desktop navigation exposes Community and Premium ticker stays compact and single-line', async () => {
  const navbar = await read('../../components/Navbar.js');
  const ticker = await read('../../components/PremiumTicker.module.css');
  assert.match(navbar, /href="\/community" aria-label="Community"/);
  assert.match(ticker, /min-height: 36px/);
  assert.match(ticker, /@media \(prefers-reduced-motion: reduce\)/);
  assert.match(ticker, /\.message\[aria-hidden="true"\] \{ display: none; \}/);
  assert.match(ticker, /white-space: nowrap/);
  assert.match(ticker, /min-height: 24px/);
});
