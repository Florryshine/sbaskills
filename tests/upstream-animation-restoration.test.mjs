import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const upstream = (...parts) => path.join(root, 'vendor/claude-animation-skills', ...parts);

 test('Stick Figure restores the complete upstream skill, starter project and production tools', () => {
  const files = [
    'LICENSE', 'kit/setup.sh', 'kit/setup.ps1', 'kit/package.json', 'kit/anim.py', 'kit/words.py',
    'skills/stick-figure/SKILL.md', 'skills/stick-figure/engine/make.sh',
    'skills/stick-figure/engine/template/audio.py', 'skills/stick-figure/engine/template/script.json',
    'skills/stick-figure/engine/template/captions.json', 'skills/stick-figure/engine/template/audio/vo_kokoro.wav',
    'skills/stick-figure/engine/template/audio/words_ref.json',
    'skills/stick-figure/engine/template/web/chars.js', 'skills/stick-figure/engine/template/web/env.js',
    'skills/stick-figure/engine/template/web/index.html', 'skills/stick-figure/engine/template/web/lib.js',
    'skills/stick-figure/engine/template/web/main.js', 'skills/stick-figure/engine/template/web/shots.js',
    'skills/stick-figure/engine/template/web/warp.js', 'skills/stick-figure/engine/template/web/words.js',
    'skills/stick-figure/engine/template/web/fonts/Lora-Variable.ttf',
    'skills/stick-figure/engine/template/web/fonts/Poppins-Bold.ttf',
    'skills/stick-figure/engine/tools/align.py', 'skills/stick-figure/engine/tools/render.js',
    'skills/stick-figure/engine/tools/tts_kokoro.py', 'skills/stick-figure/engine/tools/tts_elevenlabs.py',
  ];
  for (const file of files) assert.ok(existsSync(upstream(...file.split('/'))), file);
  assert.ok(readFileSync(upstream('skills/stick-figure/engine/make.sh'), 'utf8').includes('align.py'));
  assert.ok(readFileSync(upstream('skills/stick-figure/engine/make.sh'), 'utf8').includes('render.js'));
});

test('Zach 3D restores every procedural module, the full scene renderer and caption utility', () => {
  const files = [
    'skills/zach-d-films/SKILL.md', 'skills/zach-d-films/engine/captions.py',
    'skills/zach-d-films/engine/index.html', 'skills/zach-d-films/engine/render.mjs',
    'skills/zach-d-films/engine/src/anim.js', 'skills/zach-d-films/engine/src/human.js',
    'skills/zach-d-films/engine/src/main.js', 'skills/zach-d-films/engine/src/materials.js',
    'skills/zach-d-films/engine/src/props.js', 'skills/zach-d-films/engine/src/shots.js',
    'skills/zach-d-films/engine/src/textures.js',
  ];
  for (const file of files) assert.ok(existsSync(upstream(...file.split('/'))), file);
  assert.ok(readFileSync(upstream('skills/zach-d-films/engine/src/shots.js'), 'utf8').includes("from './props.js'"));
  assert.ok(readFileSync(upstream('skills/zach-d-films/engine/render.mjs'), 'utf8').includes('playwright'));
});

test('the upstream MIT license is preserved', () => {
  assert.ok(readFileSync(upstream('LICENSE'), 'utf8').includes('MIT License'));
});
