// Pure, deterministic sync-reference validation shared by the Whiteboard planner.
// Word positions are zero-based, matching the parser's phrase/word references.

const VISUAL_TYPES = new Set([
  'illustration', 'equation', 'arrow', 'text', 'bullet', 'callout', 'tick', 'highlight',
]);

function normalizeToken(value) {
  return String(value ?? '').toLowerCase().replace(/[^a-z0-9\s]/g, '').trim();
}

function findPhraseIndex(words, phrase) {
  const target = normalizeToken(phrase).split(/\s+/).filter(Boolean);
  if (!target.length || !words.length) return null;
  const normalizedWords = words.map(normalizeToken);
  for (let start = 0; start <= normalizedWords.length - target.length; start++) {
    if (target.every((word, offset) => normalizedWords[start + offset] === word)) return start;
  }
  return null;
}

/** Resolve a parsed SyncRef to a narration word index. Invalid references return null. */
export function resolveSyncWordIndex(sync, narrationWords) {
  if (!Array.isArray(narrationWords) || narrationWords.length === 0 || !sync || typeof sync !== 'object') {
    return null;
  }

  switch (sync.kind) {
    case 'phrase':
      return typeof sync.phrase === 'string' ? findPhraseIndex(narrationWords, sync.phrase) : null;
    case 'word':
      return Number.isInteger(sync.index) && sync.index >= 0 && sync.index < narrationWords.length
        ? sync.index
        : null;
    case 'fraction':
      return Number.isFinite(sync.fraction) && sync.fraction >= 0 && sync.fraction <= 1
        ? Math.round(sync.fraction * (narrationWords.length - 1))
        : null;
    default:
      return null;
  }
}

/**
 * Return only real visual elements with valid sync references, plus their
 * distinct sorted narration positions. Unsynchronised parser fallback text
 * deliberately does not count as a planned visual beat.
 */
export function collectVisualSyncPoints(elements, narrationWords) {
  const syncedVisuals = [];
  const positions = new Set();

  for (const element of Array.isArray(elements) ? elements : []) {
    if (!element || !VISUAL_TYPES.has(element.type)) continue;
    const position = resolveSyncWordIndex(element.sync, narrationWords);
    if (position === null) continue;
    syncedVisuals.push({ element, position });
    positions.add(position);
  }

  return { syncedVisuals, syncPoints: [...positions].sort((a, b) => a - b) };
}

/** Check narration coverage and the maximum spacing between visual sync points. */
/**
 * Enforce a continuous visual rhythm. At 150 wpm, 8 words is about 3.2s:
 * the board should receive a new drawing/writing action before a viewer is
 * left watching an unchanged composition. Short scenes still need at least
 * one action, while longer scenes are checked at both edges and between beats.
 */
export function getSyncCoverageIssue(syncPoints, narrationWordCount) {
  if (!Array.isArray(syncPoints) || narrationWordCount <= 8) return null;
  if (syncPoints.length === 0) return { type: 'missing' };

  const maxGap = 8;
  const maxEdgeGap = 8;
  if (syncPoints[0] > maxEdgeGap) {
    return { type: 'leading-gap', gap: syncPoints[0], maxGap: maxEdgeGap };
  }
  const trailingGap = narrationWordCount - 1 - syncPoints[syncPoints.length - 1];
  if (trailingGap > maxEdgeGap) {
    return { type: 'trailing-gap', gap: trailingGap, maxGap: maxEdgeGap };
  }

  for (let index = 1; index < syncPoints.length; index++) {
    const gap = syncPoints[index] - syncPoints[index - 1];
    if (gap > maxGap) return { type: 'gap', gap, maxGap };
  }
  return null;
}
