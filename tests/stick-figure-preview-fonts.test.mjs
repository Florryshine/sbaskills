import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { restoreStickFigurePreviewFonts, FONT_FILES, SOURCE_DIR, TARGET_DIR } =
  require('../scripts/restore-stick-figure-preview-fonts.js');

test('the preview mirror restores its fonts byte-identical from the upstream skill', t => {
  if (!FONT_FILES.every(file => existsSync(path.join(SOURCE_DIR, file)))) {
    return t.skip('upstream stick-figure skill fonts are not present in this checkout');
  }
  rmSync(TARGET_DIR, { recursive: true, force: true });
  const restored = restoreStickFigurePreviewFonts({ quiet: true });
  assert.deepEqual(restored.sort(), [...FONT_FILES].sort());
  for (const file of FONT_FILES) {
    const target = path.join(TARGET_DIR, file);
    assert.ok(existsSync(target), file + ' was restored into the preview mirror');
    assert.ok(readFileSync(target).equals(readFileSync(path.join(SOURCE_DIR, file))), file + ' is byte-identical to the upstream skill');
  }
  assert.deepEqual(restoreStickFigurePreviewFonts({ quiet: true }), [], 'restore is idempotent');
});
