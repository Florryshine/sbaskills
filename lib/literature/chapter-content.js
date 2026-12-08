/**
 * Shared, source-grounded preparation for prescribed literature chapters.
 *
 * Knowledge Assets have historically stored a mixture of structured teaching
 * fields and raw source payloads. This adapter extracts only source-like text;
 * it never invents chapter facts and keeps a bounded source excerpt for prompts.
 */
const SOURCE_KEYS = new Set([
  'chaptertext', 'rawtext', 'rawcontent', 'source_text', 'sourcetext',
  'fulltext', 'content', 'text', 'passage', 'excerpt', 'dialogue',
  'transcript',
]);

export function normalizeSourceText(value) {
  return String(value ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/[\t\u00a0 ]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function collectSourceStrings(value, out, seen, depth = 0) {
  if (depth > 5 || value == null) return;
  if (typeof value === 'string') {
    const text = normalizeSourceText(value);
    // A raw_content column may itself contain serialized JSON. Prefer the
    // actual text fields inside it over the JSON wrapper and field names.
    if (text.startsWith('{') || text.startsWith('[')) {
      try {
        collectSourceStrings(JSON.parse(text), out, seen, depth + 1);
        return;
      } catch { /* ordinary prose beginning with a brace */ }
    }
    if (text.length >= 40 && !seen.has(text)) {
      seen.add(text);
      out.push(text);
    }
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) collectSourceStrings(item, out, seen, depth + 1);
    return;
  }
  if (typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) {
      const normalizedKey = key.toLowerCase().replace(/[^a-z_]/g, '');
      if (SOURCE_KEYS.has(normalizedKey) || SOURCE_KEYS.has(normalizedKey.replace(/_/g, ''))) {
        collectSourceStrings(child, out, seen, depth + 1);
      } else if (child && typeof child === 'object') {
        collectSourceStrings(child, out, seen, depth + 1);
      }
    }
  }
}

/**
 * Extract chapter/source prose from known Knowledge Asset payload fields.
 * Structured summaries are deliberately not treated as primary evidence.
 */
export function extractChapterSource(asset = {}, explicitSource = '') {
  // Explicit chapter input and the dedicated chapter_text column always outrank
  // generated raw_content, which may contain scripts or summaries.
  const explicit = normalizeSourceText(explicitSource);
  if (explicit) return explicit.slice(0, 24000);
  const dedicated = normalizeSourceText(asset.chapter_text || asset.chapterText);
  if (dedicated) return dedicated.slice(0, 24000);

  const candidates = [
    asset.raw_content,
    asset.rawContent,
    asset.source_text,
    asset.full_text,
    asset.content,
  ];
  const isLiteratureAsset =
    /literature|novel/i.test(String(asset.subject || '')) ||
    /literature|novel/i.test(String(asset.topic_type || '')) ||
    asset.source === 'prescribed_literature_chapter';
  const collected = [];
  const seen = new Set();
  for (const candidate of candidates) {
    // Plain raw_content may be an old generated script. Only accept unstructured
    // prose as a chapter source when the asset is explicitly literature-related.
    const text = typeof candidate === 'string' ? normalizeSourceText(candidate) : '';
    const looksSerialized = text.startsWith('{') || text.startsWith('[');
    if (typeof candidate === 'string' && !looksSerialized && !isLiteratureAsset) continue;
    collectSourceStrings(candidate, collected, seen);
  }
  if (!collected.length) return '';
  // Prefer the longest remaining source-like payload; small snippets are often metadata.
  return collected.sort((a, b) => b.length - a.length)[0].slice(0, 24000);
}

export function buildChapterEvidenceInstructions(source, chapterReference = '') {
  const chapter = normalizeSourceText(source);
  if (!chapter) return '';
  const reference = normalizeSourceText(chapterReference) || 'the supplied chapter text';
  return `
PRESCRIBED-LITERATURE SOURCE (PRIMARY EVIDENCE):
Chapter reference: ${reference}
The source text below is the only authority for chapter-specific facts.
Do not import plot details, character relationships, names, dialogue, locations,
amounts, dates, sequence, or events from memory or other editions.
If a detail is absent or unclear, do not ask about it and do not guess.
For every factual claim or question, retain a short exact evidence excerpt
copied from the source and identify the chapter reference. Never fabricate a
quotation. Prefer small but examinable details that a careful reader can verify.

SOURCE TEXT BEGIN
${chapter}
SOURCE TEXT END
`;
}

export function excerptExistsInSource(excerpt, source) {
  const cleanExcerpt = normalizeSourceText(excerpt).toLowerCase();
  const cleanSource = normalizeSourceText(source).toLowerCase();
  if (!cleanExcerpt || cleanExcerpt.length < 12 || !cleanSource) return false;
  return cleanSource.includes(cleanExcerpt);
}
