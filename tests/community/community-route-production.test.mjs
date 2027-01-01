import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('the /community directory is backed by the authenticated community provider', async () => {
  const page = await readFile(new URL('../../app/community/page.js', import.meta.url), 'utf8');
  assert.match(page, /useCommunity/);
  assert.match(page, /CommunityProvider/);
  assert.doesNotMatch(page, /STARTER_MESSAGES|Preview mode|Not connected to chat storage|useState\(STARTER_MESSAGES\)/);
});

test('the legacy local-only community preview page is not present', async () => {
  await assert.rejects(
    readFile(new URL('../../app/community/page.jsx', import.meta.url), 'utf8'),
    { code: 'ENOENT' },
  );
});
