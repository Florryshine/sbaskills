// Deterministic Whiteboard sync recovery. Never changes narration or invents domain content.
const VISUAL = /^(draw|image|img|text|bullet|arrow|highlight|equation|callout|tick)\\s*:/i;

function wordsOf(text) { return String(text || '').trim().split(/\\s+/).filter(Boolean); }
function normalize(word) { return String(word || '').toLowerCase().replace(/[^a-z0-9]/g, ''); }
function phraseIndex(words, phrase) {
  const target = wordsOf(phrase).map(normalize).filter(Boolean);
  if (!target.length) return null;
  const source = words.map(normalize);
  for (let i = 0; i <= source.length - target.length; i++) {
    if (target.every((w, j) => source[i + j] === w)) return i;
  }
  return null;
}
function syncIndex(line, words) {
  const phrase = line.match(/\\bsync:(?:"([^"]*)"|'([^']*)'|([^\\s]+))/i);
  if (phrase) return phraseIndex(words, phrase[1] ?? phrase[2] ?? phrase[3]);
  const word = line.match(/\\bword:([^\\s]+)/i);
  if (word) {
    const n = Number(word[1]);
    return Number.isInteger(n) && n >= 0 && n < words.length ? n : null;
  }
  const fraction = line.match(/\\bfraction:([^\\s]+)/i);
  if (fraction) {
    const n = Number(fraction[1]);
    return Number.isFinite(n) && n >= 0 && n <= 1 ? Math.round(n * (words.length - 1)) : null;
  }
  return null;
}
function replaceSync(line, index) {
  // Sync options are the final option in the supported DSL. Remove a malformed
  // timing option only; preserve all other visual properties.
  const clean = line.replace(/\\s+(?:sync|word|fraction):.*$/i, '');
  return clean + ' word:' + index;
}
function anchorIndexes(count) {
  if (count <= 25) return [0];
  const middle = Math.round((count - 1) * 0.5);
  const late = count > 45 ? count - 1 : Math.floor((count - 1) * 0.8);
  return [...new Set([0, middle, late])];
}
function labelAt(words, index) {
  // Use a short, verbatim phrase from the narration, not generated wording.
  return words.slice(index, Math.min(words.length, index + 3)).join(' ') || words[index] || '';
}

/**
 * Repairs missing/invalid syncs and adds plain written labels only when the
 * script has too few distinct visual beats to cover the spoken explanation.
 * Existing valid visual meaning and narration are preserved.
 */
export function repairWhiteboardSyncs(source) {
  if (typeof source !== 'string' || !source.trim()) return source;
  const lines = source.replace(/\\r\\n?/g, '\\n').split('\\n');
  const starts = [];
  for (let i = 0; i < lines.length; i++) if (/^\\s*scene\\s+/i.test(lines[i])) starts.push(i);
  if (!starts.length) return source;

  for (let s = 0; s < starts.length; s++) {
    const start = starts[s];
    const end = starts[s + 1] ?? lines.length;
    const narration = [];
    const visualIndexes = [];
    for (let i = start + 1; i < end; i++) {
      const n = lines[i].match(/^\\s*(?:narration|voiceover|speech)\\s*:\\s*(.*)$/i);
      if (n) narration.push(n[1].trim());
      if (VISUAL.test(lines[i].trim())) visualIndexes.push(i);
    }
    const words = wordsOf(narration.join(' '));
    if (!words.length) continue;
    const anchors = anchorIndexes(words.length);
    const used = new Set();
    const validByLine = new Map();

    for (const i of visualIndexes) {
      const pos = syncIndex(lines[i], words);
      if (pos !== null) { used.add(pos); validByLine.set(i, pos); }
    }

    // Give existing unsynchronised visuals the next missing narration anchor.
    for (const i of visualIndexes) {
      if (validByLine.has(i)) continue;
      const missing = anchors.find((pos) => !used.has(pos));
      if (missing === undefined) break;
      lines[i] = replaceSync(lines[i], missing);
      used.add(missing);
      validByLine.set(i, missing);
    }

    // A substantive scene must time its actual diagram/illustration, not only
    // text labels. If one exists but has no valid sync, anchor it at the start.
    if (words.length > 25) {
      const diagramLine = visualIndexes.find((i) => /^(?:draw|image|img|equation|arrow)\\s*:/i.test(lines[i].trim()));
      if (diagramLine !== undefined && syncIndex(lines[diagramLine], words) === null) {
        lines[diagramLine] = replaceSync(lines[diagramLine], 0);
        used.add(0);
      }
    }

    // Fill remaining required time positions with concise, verbatim narration
    // labels. This is deterministic and never creates new factual assertions.
    for (const pos of anchors) {
      if (used.has(pos)) continue;
      const phrase = labelAt(words, pos);
      if (!phrase) continue;
      lines.splice(end + (lines.length - end), 0, 'text: ' + phrase + ' word:' + pos);
      used.add(pos);
    }
  }
  return lines.join('\\n');
}
