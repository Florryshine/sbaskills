import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const workspace = await readFile(new URL('../components/story-animation/EngineWorkspace.jsx', import.meta.url), 'utf8');
const panel = await readFile(new URL('../components/story-animation/StickFigureProductionPanel.jsx', import.meta.url), 'utf8');
const api = await readFile(new URL('../app/api/admin/stickman-engine/route.js', import.meta.url), 'utf8');
const worker = await readFile(new URL('../local-video-renderer/stickman-worker.js', import.meta.url), 'utf8');

test('independent Stick Figure workspace mounts the production panel only for its engine', () => {
  assert.match(workspace, /StickFigureProductionPanel/);
  assert.match(workspace, /engine === 'stick'/);
});

test('production panel submits topic jobs through the existing authenticated Stickman API', () => {
  assert.match(panel, /\/api\/admin\/stickman-engine/);
  assert.match(panel, /useAI:\s*true/);
  assert.match(panel, /autoPublish:\s*false/);
  assert.match(api, /export async function POST/);
  assert.match(api, /if \(useAI && !topic\)/);
});

test('production panel polls the existing job and exposes final MP4 and retry', () => {
  assert.match(panel, /setTimeout\(poll, 5000\)/);
  assert.match(panel, /job\.video_url/);
  assert.match(panel, /action:\s*'retry'/);
  assert.match(api, /export async function PATCH/);
});

test('existing worker remains responsible for narration, rendering and storage', () => {
  assert.match(worker, /synthesizeLine/);
  assert.match(worker, /renderVideo\(/);
  assert.match(worker, /uploadFinalVideo\(/);
  assert.match(worker, /status:\s*'ready'/);
});
