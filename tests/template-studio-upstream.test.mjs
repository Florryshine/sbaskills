import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(process.cwd(), 'vendor/claude-animation-skills');
const ids = ['kurzgesagt','dan-koe','breakdown','graph','map-route','low-poly','minecraft','minimalistic-graphics'];

test('all eight upstream template skills retain their original instructions, builder and HTML renderer', () => {
  for (const id of ids) {
    const dir = resolve(root, 'skills', id);
    for (const file of ['SKILL.md','build.py','template.html']) {
      assert.equal(existsSync(resolve(dir, file)), true, id + '/' + file);
      assert.ok(readFileSync(resolve(dir, file), 'utf8').length > 100, id + '/' + file);
    }
  }
});

test('the shared original renderer, setup and font assets are present', () => {
  for (const file of ['kit/anim.py','kit/words.py','kit/package.json','kit/setup.sh','kit/setup.ps1','LICENSE']) {
    assert.equal(existsSync(resolve(root, file)), true, file);
  }
  for (const file of ['inter-500-normal.woff2','inter-600-normal.woff2','inter-700-normal.woff2','inter-tight-latin-700-normal.woff2','inter-tight-latin-800-normal.woff2','jetbrains-mono-latin-500-normal.woff2','poppins-latin-400-normal.woff2','poppins-latin-500-normal.woff2','poppins-latin-600-normal.woff2','PixelifySans-700-normal.woff2']) {
    assert.equal(existsSync(resolve(root, 'kit/fonts', file)), true, file);
  }
});

test('Template Studio exposes the original per-skill renderer paths without falsely enabling production', async () => {
  const { TEMPLATE_CATALOG } = await import('../lib/template-studio/catalog.mjs');
  const { getUpstreamTemplateRuntime } = await import('../lib/template-studio/upstream-runtime.mjs');
  for (const item of TEMPLATE_CATALOG) {
    assert.equal(item.productionReady, false, item.id);
    assert.equal(item.upstreamSkillPath, `vendor/claude-animation-skills/skills/${item.id}/SKILL.md`);
    assert.equal(item.upstreamBuildPath, `vendor/claude-animation-skills/skills/${item.id}/build.py`);
    assert.equal(item.upstreamTemplatePath, `vendor/claude-animation-skills/skills/${item.id}/template.html`);
    const runtime = getUpstreamTemplateRuntime(item.id);
    assert.equal(runtime.templateId, item.id);
    assert.equal(runtime.requiresThree, item.renderer === 'hyperframes-three');
  }
  assert.equal(getUpstreamTemplateRuntime('not-a-template'), null);
});
