import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('Template Studio has its own admin destination and navigation entry', () => {
  assert.equal(existsSync(new URL('../app/admin/template-studio/page.js', import.meta.url)), true);
  assert.match(read('../components/AdminSidebar.js'), /\/admin\/template-studio/);
});

test('template registry excludes the existing SBA Whiteboard and contains the fork styles', async () => {
  const { TEMPLATE_CATALOG } = await import('../lib/template-studio/catalog.mjs');
  const ids = TEMPLATE_CATALOG.map((item) => item.id);
  for (const id of ['kurzgesagt','dan-koe','breakdown','graph','map-route','low-poly','minecraft','minimalistic-graphics']) assert.ok(ids.includes(id), id);
  assert.ok(!ids.includes('whiteboard'));
});

test('templates are previewable but not falsely advertised as production-ready', async () => {
  const { TEMPLATE_CATALOG, getTemplateById } = await import('../lib/template-studio/catalog.mjs');
  assert.equal(TEMPLATE_CATALOG.length, 8);
  for (const item of TEMPLATE_CATALOG) {
    assert.equal(item.previewAvailable, true);
    assert.equal(item.productionReady, false);
    assert.equal(getTemplateById(item.id).id, item.id);
  }
  assert.equal(getTemplateById('unknown'), null);
});

test('all eight template styles have a dedicated animated Remotion renderer', async () => {
  const { TEMPLATE_IDS } = await import('../remotion/template-studio/TemplateStudioVideo.jsx').catch(() => ({ TEMPLATE_IDS: [] }));
  const source = read('../remotion/template-studio/TemplateStudioVideo.jsx');
  for (const id of ['kurzgesagt','dan-koe','breakdown','graph','map-route','low-poly','minecraft','minimalistic-graphics']) {
    assert.ok(source.includes("'" + id + "'") || source.includes(id), id);
  }
  assert.equal(TEMPLATE_IDS.length, 8);
});

test('Template Studio uses the live Remotion player and keeps final generation disabled', () => {
  const page = read('../components/template-studio/TemplateStudio.jsx');
  assert.match(page, /@remotion\/player/);
  assert.match(page, /TemplateStudioVideo/);
  assert.match(page, /disabled/);
});
