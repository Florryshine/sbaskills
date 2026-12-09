import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('each animation engine has its own admin destination', () => {
  for (const route of [
    '../app/admin/story-motion/page.js',
    '../app/admin/stick-figure/page.js',
    '../app/admin/zach-3d/page.js',
  ]) assert.equal(existsSync(new URL(route, import.meta.url)), true, route);
});

test('engine workspaces are locked to one engine and do not render shared tabs', () => {
  const workspace = read('../components/story-animation/EngineWorkspace.jsx');
  assert.match(workspace, /initialEngine/);
  assert.match(workspace, /engineLocked/);
  assert.doesNotMatch(workspace, /Story Motion 2D.*Stick Figure 2D.*Zach-style 3D/s);
});

test('legacy combined route redirects to Story Motion without removing existing engine URLs', () => {
  const legacy = read('../app/admin/story-animation/page.js');
  assert.match(legacy, /redirect\(['"]\/admin\/story-motion['"]\)/);
  assert.match(read('../components/AdminSidebar.js'), /\/admin\/story-motion/);
  assert.match(read('../components/AdminSidebar.js'), /\/admin\/stick-figure/);
  assert.match(read('../components/AdminSidebar.js'), /\/admin\/zach-3d/);
});
