// Deterministic recovery for common LLM Whiteboard DSL formatting mistakes.
// This is deliberately conservative: it never fabricates arrow geometry or teaching content.

const SUPPORTED_LAYOUTS = new Set(['title', 'concept', 'diagram', 'list', 'equation', 'summary']);
const LAYOUT_ALIASES = new Map([
  ['overview', 'concept'],
  ['intro', 'title'],
  ['introduction', 'title'],
  ['opening', 'title'],
  ['explanation', 'concept'],
  ['process', 'diagram'],
  ['flow', 'diagram'],
  ['comparison', 'diagram'],
  ['steps', 'list'],
  ['recap', 'summary'],
  ['conclusion', 'summary'],
  ['takeaway', 'summary'],
]);

function validPoint(value) {
  if (typeof value !== 'string') return false;
  const parts = value.split(',').map((part) => Number(part.trim()));
  return parts.length === 2 &&
    parts.every((part) => Number.isFinite(part) && part >= 0 && part <= 1920) &&
    parts[1] <= 1080;
}

/**
 * Repairs only syntax errors that can be corrected without guessing meaning.
 * Returns { script, repairs } so callers can log recovery decisions.
 */
export function normalizeWhiteboardDsl(source) {
  if (typeof source !== 'string' || !source.trim()) {
    return { script: source, repairs: [] };
  }

  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  const sceneLineIndexes = [];
  for (let i = 0; i < lines.length; i++) {
    if (/^\s*scene\s+/i.test(lines[i])) sceneLineIndexes.push(i);
  }
  const firstScene = sceneLineIndexes[0];
  const lastScene = sceneLineIndexes[sceneLineIndexes.length - 1];
  const repairs = [];

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const scene = raw.match(/^(\s*scene\s+)([a-zA-Z-]+)(.*)$/i);
    if (scene) {
      const requested = scene[2].toLowerCase();
      if (!SUPPORTED_LAYOUTS.has(requested)) {
        let replacement = LAYOUT_ALIASES.get(requested);
        if (!replacement) replacement = i === firstScene ? 'title' : i === lastScene ? 'summary' : 'concept';
        if (i === firstScene) replacement = 'title';
        if (i === lastScene) replacement = 'summary';
        lines[i] = scene[1] + replacement + scene[3];
        repairs.push({ line: i + 1, type: 'layout-alias', from: requested, to: replacement });
      }
      continue;
    }

    // An arrow is meaningful only when both explicit endpoints are valid.
    // Drop malformed arrows rather than inventing positions that could mislead.
    if (/^\s*arrow\s*:/i.test(raw)) {
      const from = raw.match(/(?:^|\s)from:([^\s]+)/i)?.[1];
      const to = raw.match(/(?:^|\s)to:([^\s]+)/i)?.[1];
      if (!validPoint(from) || !validPoint(to)) {
        const label = raw.match(/(?:^|\\s)label:([^\\s]+)/i)?.[1];
        const sync = raw.match(/(?:^|\\s)sync:(.+)$/i)?.[1]?.trim();
        const fallbackText = label || sync;
        if (fallbackText) {
          const syncPart = sync ? ' sync:' + sync : '';
          lines[i] = 'callout: ' + fallbackText + syncPart;
          repairs.push({ line: i + 1, type: 'arrow-to-callout' });
        } else {
          lines[i] = '// recovery: omitted malformed arrow without explicit valid from/to coordinates';
          repairs.push({ line: i + 1, type: 'dropped-malformed-arrow' });
        }
      }
    }
  }

  return { script: lines.join('\n'), repairs };
}

export { SUPPORTED_LAYOUTS };
