import test from 'node:test';
import assert from 'node:assert/strict';
import { relevanceScore, rankByRelevance, relevanceTokens } from '../lib/image-relevance.mjs';

const hit = (url, text) => ({ url, title: text, tags: text });

test('tokens drop generic visual words and stem plurals', () => {
  assert.deepEqual(relevanceTokens('Photo of red blood cells diagram'), ['red', 'blood', 'cell']);
});

test('unrelated tagged results are dropped, related ones ranked first', () => {
  const out = rankByRelevance([
    hit('car', 'red sports car, racing, automobile'),
    hit('partial', 'red blood donation, hospital'),
    hit('cells', 'blood cells, red blood cell, microscope'),
    hit('mix', 'blood donation hospital'),          // 1 of 3 query terms = 0.33, below the 0.34 gate
  ], 'red blood cells');
  assert.deepEqual(out.map((h) => h.url), ['cells', 'partial']);
});

test('hits without any description keep provider order and are not blanked out', () => {
  const out = rankByRelevance([{ url: 'a', title: '', tags: '' }, { url: 'b', title: '', tags: '' }], 'sunrise motivation');
  assert.deepEqual(out.map((h) => h.url), ['a', 'b']);
});

test('a query with only generic words is not filtered', () => {
  assert.equal(relevanceScore('photo background', hit('x', 'anything')), null);
  assert.equal(rankByRelevance([hit('x', 'anything')], 'photo background').length, 1);
});

test('shared search returns only relevant results from a wider pool (mocked Pixabay)', async () => {
  process.env.PIXABAY_API_KEY = 'k';
  const { searchPixabayMulti } = await import('../lib/image-search.js');
  const realFetch = globalThis.fetch; let askedPerPage;
  globalThis.fetch = async (url) => { askedPerPage = new URL(url).searchParams.get('per_page'); return { ok: true, json: async () => ({ hits: [
    { largeImageURL: 'https://p/car.jpg', pageURL: 'p1', tags: 'car, racing', user: 'u' },
    { largeImageURL: 'https://p/aorta.jpg', pageURL: 'p2', tags: 'aorta, heart, artery', user: 'u' },
    { largeImageURL: 'https://p/dog.jpg', pageURL: 'p3', tags: 'dog, pet', user: 'u' },
  ] }) }; };
  try {
    const out = await searchPixabayMulti('aorta artery', 2);
    assert.deepEqual(out.map((h) => h.url), ['https://p/aorta.jpg']);
    assert.ok(Number(askedPerPage) >= 8, 'wider candidate pool requested');
  } finally { globalThis.fetch = realFetch; }
});
