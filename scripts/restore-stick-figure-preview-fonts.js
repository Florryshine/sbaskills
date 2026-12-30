#!/usr/bin/env node
// Restore the stick-figure preview fonts from the upstream skill.
//
// The preview mirror in public/story-animation/stick-figure references
// Poppins-Bold.ttf and Lora-Variable.ttf so the admin preview renders captions
// in exactly the typeface the rendered MP4 uses. The font binaries themselves
// live with the upstream skill (next to their OFL licenses) and are copied
// here instead of being committed a second time. next.config.js runs this on
// every dev-server start and production build, and it is safe to run manually:
//
//   node scripts/restore-stick-figure-preview-fonts.js
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const SOURCE_DIR = path.join(ROOT, 'vendor/claude-animation-skills/skills/stick-figure/engine/template/web/fonts');
const TARGET_DIR = path.join(ROOT, 'public/story-animation/stick-figure/fonts');
const FONT_FILES = ['Poppins-Bold.ttf', 'Lora-Variable.ttf', 'OFL-poppins.txt', 'OFL-lora.txt'];

function restoreStickFigurePreviewFonts({ quiet = false } = {}) {
  const restored = [];
  try {
    fs.mkdirSync(TARGET_DIR, { recursive: true });
    for (const file of FONT_FILES) {
      const from = path.join(SOURCE_DIR, file);
      const to = path.join(TARGET_DIR, file);
      if (!fs.existsSync(from)) continue; // partial checkout without the skill
      if (fs.existsSync(to) && fs.statSync(to).size === fs.statSync(from).size) continue; // already restored
      fs.copyFileSync(from, to);
      restored.push(file);
    }
  } catch (error) {
    // Preview fonts must never fail a build; the engine falls back to system
    // fonts when the files are absent.
    if (!quiet) console.warn('[stick-figure-fonts] restore skipped: ' + error.message);
    return restored;
  }
  if (!quiet && restored.length) console.log('[stick-figure-fonts] restored from the upstream skill: ' + restored.join(', '));
  return restored;
}

if (require.main === module) restoreStickFigurePreviewFonts({ quiet: false });

module.exports = { restoreStickFigurePreviewFonts, FONT_FILES, SOURCE_DIR, TARGET_DIR };
