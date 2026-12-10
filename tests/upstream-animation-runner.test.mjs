import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { buildUpstreamAnimationRenderCommand, resolveUpstreamAnimationEngine } from '../lib/story-animation/upstream-engine-runner.mjs';

const root = '/workspace/sbaskills';
test('Stick Figure resolves the original build script and uses its native mixed-audio renderer', () => {
  const resolved = resolveUpstreamAnimationEngine('stick-figure', root);
  assert.equal(resolved.entrypoint, path.join(root, 'vendor/claude-animation-skills/skills/stick-figure/engine/make.sh'));
  const command = buildUpstreamAnimationRenderCommand('stick-figure', '/tmp/my-reel', { repoRoot: root, voice: 'kokoro' });
  assert.equal(command.command, 'bash');
  assert.deepEqual(command.args.slice(-2), [resolved.entrypoint, '/tmp/my-reel']);
  assert.equal(command.args.at(-1), 'kokoro');
  assert.equal(command.audioMode, 'mixed');
});
test('Zach 3D resolves its independent renderer and emits a silent render before optional mux', () => {
  const resolved = resolveUpstreamAnimationEngine('zach-3d', root);
  assert.equal(resolved.entrypoint, path.join(root, 'vendor/claude-animation-skills/skills/zach-d-films/engine/render.mjs'));
  const command = buildUpstreamAnimationRenderCommand('zach-3d', '/tmp/zach-project', { repoRoot: root, fps: 24 });
  assert.equal(command.command, 'node');
  assert.deepEqual(command.args, ['render.mjs', 'video', 'silent.mp4', '24']);
  assert.equal(command.audioMode, 'silent-unless-muxed');
});
test('unsupported upstream engines are rejected instead of routed to another engine', () => {
  assert.throws(() => resolveUpstreamAnimationEngine('whiteboard', root), /Unsupported upstream animation engine/);
  assert.throws(() => buildUpstreamAnimationRenderCommand('story-motion', '/tmp/story', { repoRoot: root }), /Unsupported upstream animation engine/);
});
