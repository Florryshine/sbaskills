// Shared relevance ranking for stock-image search results.
// Compares the search query with each hit's descriptive text (tags/title/alt). Hits whose text
// clearly does not match the query are dropped; hits with no descriptive text keep the provider's
// own ordering (Pexels/Wikimedia often supply none), so backgrounds are not blanked unnecessarily.

const STOP = new Set(['the', 'and', 'for', 'with', 'from', 'that', 'this', 'are', 'was', 'its', 'how', 'what', 'why', 'into', 'about',
  'image', 'images', 'photo', 'photos', 'picture', 'pictures', 'diagram', 'illustration', 'background', 'backgrounds', 'stock', 'free',
  'video', 'videos', 'showing', 'hd', 'high', 'quality', 'wallpaper', 'file', 'jpg', 'jpeg', 'png', 'svg', 'commons']);

const stem = (w) => (w.length > 4 ? w.replace(/(ies|ing|ed|es|s)$/, (m) => (m === 'ies' ? 'y' : '')) : w);

export function relevanceTokens(text) {
  return [...new Set(String(text || '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((t) => t.length > 2 && !STOP.has(t)).map(stem))];
}

export function relevanceScore(query, hit) {
  const q = relevanceTokens(query);
  if (!q.length) return null;                       // nothing meaningful to match against
  const text = `${hit?.title || ''} ${hit?.tags || ''}`;
  if (!text.trim()) return null;                    // hit carries no description: unscored
  const have = new Set(relevanceTokens(text));
  return q.filter((t) => have.has(t)).length / q.length;
}

export function rankByRelevance(hits, query, { min = Number(process.env.IMAGE_RELEVANCE_MIN || 0.34) } = {}) {
  const scored = (hits || []).filter((h) => h && h.url).map((hit, order) => ({ hit, order, score: relevanceScore(query, hit) }));
  const passing = scored.filter((x) => x.score !== null && x.score >= min).sort((a, b) => b.score - a.score || a.order - b.order);
  const unscored = scored.filter((x) => x.score === null);
  return [...passing, ...unscored].map((x) => ({ ...x.hit, relevance: x.score }));
}
