import test from 'node:test';
import assert from 'node:assert/strict';
import { TEMPLATE_CATALOG } from '../lib/template-studio/catalog.mjs';
import { UPSTREAM_TEMPLATE_SPEC_DEFAULTS, validateUpstreamTemplateSpec } from '../lib/template-studio/spec-contract.mjs';

test('all thirteen original templates have a strict, renderer-specific production input contract', () => {
  assert.equal(TEMPLATE_CATALOG.length, 13);
  for (const template of TEMPLATE_CATALOG) {
    assert.ok(Object.hasOwn(UPSTREAM_TEMPLATE_SPEC_DEFAULTS, template.id), template.id);
  }
  for (const id of ['kurzgesagt', 'dan-koe', 'low-poly', 'minecraft', 'minimalistic-graphics', 'anthropic', 'ps2', 'roblox', 'sims', 'vox']) {
    assert.ok(validateUpstreamTemplateSpec(id, {}));
  }
});

test('Graph refuses to invent data and requires at least two non-negative values', () => {
  assert.throws(() => validateUpstreamTemplateSpec('graph', { label: 'JAMB scores' }), /values/);
  assert.throws(() => validateUpstreamTemplateSpec('graph', { values: [1] }), /two or more/);
  assert.deepEqual(
    validateUpstreamTemplateSpec('graph', { label: 'Scores', values: [10, 20, 30] }),
    { label: 'Scores', values: [10, 20, 30], labels: [], final: null, prefix: '', suffix: '', decimals: 0, dark: false },
  );
});

test('Map Route refuses incomplete route facts', () => {
  assert.throws(() => validateUpstreamTemplateSpec('map-route', { destination: 'Ekpoma' }), /minutes.*distance/i);
  assert.deepEqual(
    validateUpstreamTemplateSpec('map-route', { destination: 'Ekpoma', minutes: 25, distance: 18 }),
    { destination: 'Ekpoma', minutes: 25, distance: 18, unit: 'km', places: [], accent: '#2f7cf6', seed: 7 },
  );
});

test('Breakdown requires six supplied factual layer labels and never invents them', () => {
  assert.deepEqual(UPSTREAM_TEMPLATE_SPEC_DEFAULTS.breakdown.labels, []);
  assert.throws(() => validateUpstreamTemplateSpec('breakdown', {}), /six/);
  assert.throws(() => validateUpstreamTemplateSpec('breakdown', { title: 'Cell' }), /six/);
  const labels = [['Membrane'], ['Wall'], ['Cytoplasm'], ['Nucleus'], ['Vacuole'], ['Chloroplast']];
  assert.equal(validateUpstreamTemplateSpec('breakdown', { title: 'Plant cell', labels }).labels.length, 6);
});

test('rejects unknown templates, unexpected fields, invalid types and renderer control paths', () => {
  assert.throws(() => validateUpstreamTemplateSpec('not-real', {}), /Unknown/);
  assert.throws(() => validateUpstreamTemplateSpec('kurzgesagt', { lines: ['x'], out: '/etc/passwd' }), /unsupported field/i);
  assert.throws(() => validateUpstreamTemplateSpec('kurzgesagt', { lines: ['x'.repeat(80)] }), /32 characters/);
  assert.throws(() => validateUpstreamTemplateSpec('minecraft', { lines: ['ok'], template: '../evil.html' }), /unsupported field/i);
});
