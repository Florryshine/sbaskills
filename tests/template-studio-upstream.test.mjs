import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(process.cwd(), 'vendor/claude-animation-skills');
const ids = ['kurzgesagt','dan-koe','breakdown','graph','map-route','low-poly','minecraft','minimalistic-graphics','anthropic','ps2','roblox','sims','vox'];

test('all thirteen upstream template skills retain their original instructions, builder and HTML renderer', () => {
  for (const id of ids) {
    const dir = resolve(root, 'skills', id);
    for (const file of ['SKILL.md','build.py','template.html']) {
      assert.equal(existsSync(resolve(dir, file)), true, id + '/' + file);
      assert.ok(readFileSync(resolve(dir, file), 'utf8').length > 100, id + '/' + file);
    }
  }
  assert.equal(existsSync(resolve(root, 'skills/vox/world.json')), true, 'vox/world.json');
});

test('the shared original renderer, setup and font assets are present — including the GSAP bundle the builders require', () => {
  for (const file of ['kit/anim.py','kit/words.py','kit/package.json','kit/setup.sh','kit/setup.ps1','LICENSE','kit/vendor/gsap.min.js']) {
    assert.equal(existsSync(resolve(root, file)), true, file);
  }
  // anim.py hard-fails without this file, and the render workers never run setup.sh,
  // so the bundle must live in the repository itself.
  assert.ok(readFileSync(resolve(root, 'kit/vendor/gsap.min.js'), 'utf8').length > 10000, 'kit/vendor/gsap.min.js looks like the real GSAP bundle');
  assert.match(readFileSync(resolve(root, 'kit/vendor/gsap.min.js'), 'utf8'), /GreenSock/i);
  for (const file of ['inter-500-normal.woff2','inter-600-normal.woff2','inter-700-normal.woff2','inter-tight-latin-700-normal.woff2','inter-tight-latin-800-normal.woff2','jetbrains-mono-latin-500-normal.woff2','poppins-latin-400-normal.woff2','poppins-latin-500-normal.woff2','poppins-latin-600-normal.woff2','PixelifySans-700-normal.woff2',
    // fonts the five newest styles render with (upstream e225238)
    'Newsreader-500-normal.woff2','archivo-black-400-normal.woff2','montserrat-latin-800-normal.woff2',
    'OFL-newsreader.txt','OFL-archivoblack.txt','OFL-montserrat.txt']) {
    assert.equal(existsSync(resolve(root, 'kit/fonts', file)), true, file);
  }
  // The vendored kit must link every Three.js addon the templates import; the
  // pre-e225238 anim.py linked only RoomEnvironment, which made the five new
  // styles fail at render time with a 404 on the missing addons.
  const animSource = readFileSync(resolve(root, 'kit/anim.py'), 'utf8');
  for (const addon of ['environments/RoomEnvironment.js','geometries/RoundedBoxGeometry.js','utils/BufferGeometryUtils.js']) {
    assert.ok(animSource.includes(`'${addon}'`), 'kit/anim.py must link ' + addon);
  }
});

test('Template Studio exposes the original per-skill renderer paths with production enabled', async () => {
  const { TEMPLATE_CATALOG } = await import('../lib/template-studio/catalog.mjs');
  const { getUpstreamTemplateRuntime } = await import('../lib/template-studio/upstream-runtime.mjs');
  for (const item of TEMPLATE_CATALOG) {
    assert.equal(item.productionReady, true, item.id);
    assert.equal(item.upstreamSkillPath, `vendor/claude-animation-skills/skills/${item.id}/SKILL.md`);
    assert.equal(item.upstreamBuildPath, `vendor/claude-animation-skills/skills/${item.id}/build.py`);
    assert.equal(item.upstreamTemplatePath, `vendor/claude-animation-skills/skills/${item.id}/template.html`);
    const runtime = getUpstreamTemplateRuntime(item.id);
    assert.equal(runtime.templateId, item.id);
    assert.equal(runtime.requiresThree, item.renderer === 'hyperframes-three');
  }
  assert.equal(getUpstreamTemplateRuntime('not-a-template'), null);
});

test('every catalog template has a declared spec contract and the smoke renders every original builder', async () => {
  const { TEMPLATE_CATALOG } = await import('../lib/template-studio/catalog.mjs');
  const { validateUpstreamTemplateSpec, UPSTREAM_TEMPLATE_SPEC_DEFAULTS } = await import('../lib/template-studio/spec-contract.mjs');
  const smokeSource = readFileSync(resolve(process.cwd(), 'scripts/smoke-template-studio-upstream.mjs'), 'utf8');
  // Graph, Map Route and Breakdown deliberately ship empty defaults: SBA never
  // invents data, so those templates only validate once a teacher supplies real
  // values, and the smoke proves it with explicit, honest test data.
  const dataDriven = new Set(['graph', 'map-route', 'breakdown']);
  for (const item of TEMPLATE_CATALOG) {
    assert.ok(Object.hasOwn(UPSTREAM_TEMPLATE_SPEC_DEFAULTS, item.id), item.id + ' defaults declared');
    if (dataDriven.has(item.id)) {
      assert.throws(() => validateUpstreamTemplateSpec(item.id, {}), item.id + ' must require real data');
    } else {
      assert.deepEqual(validateUpstreamTemplateSpec(item.id, {}), UPSTREAM_TEMPLATE_SPEC_DEFAULTS[item.id], item.id + ' defaults validate');
    }
    const key = item.id.includes('-') ? `'${item.id}'` : item.id;
    assert.ok(smokeSource.includes(`${key}: {`), item.id + ' in the render smoke');
  }
});
