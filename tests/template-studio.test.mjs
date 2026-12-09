import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('Template Studio has its own admin destination and navigation entry', () => {
  assert.equal(existsSync(new URL('../app/admin/template-studio/page.js', import.meta.url)), true);
  assert.match(read('../components/AdminSidebar.js'), /\/admin\/template-studio/);
});

test('template registry excludes the existing SBA Whiteboard and contains all eight fork styles', async () => {
  const { TEMPLATE_CATALOG } = await import('../lib/template-studio/catalog.mjs');
  const ids = TEMPLATE_CATALOG.map((item) => item.id);
  for (const id of ['kurzgesagt','dan-koe','breakdown','graph','map-route','low-poly','minecraft','minimalistic-graphics']) assert.ok(ids.includes(id), id);
  assert.ok(!ids.includes('whiteboard'));
  assert.equal(TEMPLATE_CATALOG.length, 8);
});

test('every template has a real preview renderer and an explicit intended engine adapter', async () => {
  const { TEMPLATE_CATALOG, getTemplateById, getTemplateVisualAdapter, getTemplateEngineAdapter } = await import('../lib/template-studio/catalog.mjs');
  for (const item of TEMPLATE_CATALOG) {
    assert.equal(item.previewAvailable, true, item.id);
    assert.equal(item.productionReady, false, item.id);
    assert.ok(getTemplateVisualAdapter(item.id), item.id + ' visual adapter');
    assert.ok(getTemplateEngineAdapter(item.id), item.id + ' engine adapter');
    assert.equal(getTemplateById(item.id).id, item.id);
  }
  assert.equal(getTemplateById('unknown'), null);
  assert.equal(getTemplateVisualAdapter('unknown'), null);
  assert.equal(getTemplateEngineAdapter('unknown'), null);
});

test('engine adapter compatibility is explicit and does not route templates through Whiteboard', async () => {
  const { TEMPLATE_CATALOG, TEMPLATE_ENGINE_ADAPTERS } = await import('../lib/template-studio/catalog.mjs');
  for (const item of TEMPLATE_CATALOG) {
    const adapter = TEMPLATE_ENGINE_ADAPTERS[item.engineTarget];
    assert.ok(adapter, item.id);
    assert.ok(adapter.supportedTemplateAdapters.includes(item.adapterId), item.id);
    assert.notEqual(adapter.compositionId, 'WhiteboardVideo');
    assert.equal(adapter.status, 'integration-pending');
  }
});

test('all eight template styles have a dedicated animated preview renderer', async () => {
  const source = read('../remotion/template-studio/TemplateStudioVideo.jsx');
  for (const id of ['kurzgesagt','dan-koe','breakdown','graph','map-route','low-poly','minecraft','minimalistic-graphics']) {
    assert.ok(source.includes(id), id);
  }
  assert.match(source, /export const TEMPLATE_IDS=Object\.keys\(C\)/);
});

test('Template Studio uses the live Remotion player and does not enable incomplete production generation', () => {
  const page = read('../components/template-studio/TemplateStudio.jsx');
  assert.match(page, /@remotion\/player/);
  assert.match(page, /TemplateStudioVideo/);
  assert.match(page, /disabled/);
  assert.match(page, /integration-pending|production adapter/i);
});
