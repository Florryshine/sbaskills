// Guards the shared Remotion entry. A syntax error or an unresolved import in remotion/Root.jsx
// breaks EVERY render worker, so it must be caught before merge.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);

const EXPECTED = ['ImageExplainerVideo', 'LessonVideo', 'WhiteboardVideo', 'CartoonVideo', 'MotionGraphicsVideo', 'CharacterEngineVideo', 'CharacterEngine3DVideo', 'TegakiVideo'];

test('Root.jsx registers every composition exactly once', () => {
  const src = readFileSync('remotion/Root.jsx', 'utf8');
  for (const id of EXPECTED) {
    const n = (src.match(new RegExp(`id=\\\\?"${id}\\\\?"`, 'g')) || []).length;
    assert.equal(n, 1, `${id} must be registered exactly once (found ${n})`);
  }
});

test('remotion entry bundles: syntax is valid and every import resolves', async () => {
  const esbuild = require('esbuild');
  const result = await esbuild.build({
    entryPoints: ['remotion/index.js'], bundle: true, write: false, logLevel: 'silent',
    loader: { '.js': 'jsx', '.jsx': 'jsx', '.ttf': 'dataurl', '.woff': 'dataurl', '.woff2': 'dataurl', '.png': 'dataurl', '.svg': 'dataurl' },
    platform: 'browser', define: { 'process.env.NODE_ENV': '"production"' },
  });
  assert.ok(result.outputFiles[0].text.length > 1000);
});
