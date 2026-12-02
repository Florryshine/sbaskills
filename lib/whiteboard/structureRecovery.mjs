// Conservative structural recovery for Whiteboard DSL.
// Adds missing metadata and splits overlong scenes only at existing sentence boundaries.
// It never writes new narration or invents visual elements.
const SUBJECTS = new Set(['biology', 'chemistry', 'physics', 'mathematics', 'general']);
const VISUAL = /^(draw|image|img|text|bullet|arrow|highlight|equation|callout|tick)\s*:/i;
const DIAGRAM = /^(draw|image|img|equation|arrow)\s*:/i;
const NARRATION = /^\s*(?:narration|voiceover|speech)\s*:\s*(.*)$/i;
const META = /^\s*@([a-z]+)\s*(.*)$/i;
const SCENE = /^\s*scene\s+([a-z-]+)\b.*$/i;

function words(text) { return String(text || '').trim().split(/\s+/).filter(Boolean); }
function wordPosition(line, spoken) {
  const phrase = line.match(/\bsync:(.*?)(?=\s+[a-zA-Z]+:|$)/i);
  if (phrase) {
    const rawPhrase = phrase[1].trim().replace(/^["']|["']$/g, '');
    const target = words(rawPhrase).map(clean);
    const source = spoken.map(clean);
    if (!target.length) return null;
    for (let i = 0; i <= source.length - target.length; i++) {
      if (target.every((v, j) => source[i + j] === v)) return i;
    }
    return null;
  }
  const wi = line.match(/\bword:([^\s]+)/i);
  if (wi) {
    const n = Number(wi[1]);
    return Number.isInteger(n) && n >= 0 && n < spoken.length ? n : null;
  }
  const fr = line.match(/\bfraction:([^\s]+)/i);
  if (fr) {
    const n = Number(fr[1]);
    return Number.isFinite(n) && n >= 0 && n <= 1 ? Math.round(n * (spoken.length - 1)) : null;
  }
  return null;
}
function clean(value) { return String(value || '').toLowerCase().replace(/[^a-z0-9]/g, ''); }
function sentenceParts(text) {
  return String(text || '').match(/[^.!?]+(?:[.!?]+|$)/g)?.map((s) => s.trim()).filter(Boolean) || [];
}
function chooseSplit(text) {
  const sentences = sentenceParts(text);
  if (sentences.length < 2) return null;
  const total = words(text).length;
  let best = null;
  for (let i = 1; i < sentences.length; i++) {
    const left = sentences.slice(0, i).join(' ');
    const right = sentences.slice(i).join(' ');
    const leftCount = words(left).length;
    const rightCount = words(right).length;
    if (leftCount < 15 || rightCount < 15) continue;
    const score = Math.abs(leftCount - total / 2);
    if (!best || score < best.score) best = { left, right, leftCount, score };
  }
  return best;
}
function splitBlock(block) {
  const spokenLines = [];
  const visualLines = [];
  const otherLines = [];
  for (const line of block.lines) {
    const n = line.match(NARRATION);
    if (n) spokenLines.push(n[1].trim());
    else if (VISUAL.test(line.trim())) visualLines.push(line);
    else if (line.trim()) otherLines.push(line);
  }
  const narration = spokenLines.join(' ').trim();
  const split = chooseSplit(narration);
  if (!split) return null;
  const allWords = words(narration);
  const leftVisuals = [];
  const rightVisuals = [];
  for (const line of visualLines) {
    const pos = wordPosition(line, allWords);
    if (pos !== null && pos >= split.leftCount) rightVisuals.push(line);
    else leftVisuals.push(line);
  }
  // Both resulting scenes must retain a real visual beat. Substantive scenes
  // must also retain a diagram-like element required by the quality validator.
  const validSide = (items, spoken) =>
    items.length > 0 && (words(spoken).length <= 25 || items.some((line) => DIAGRAM.test(line.trim())));
  if (!validSide(leftVisuals, split.left) || !validSide(rightVisuals, split.right)) return null;

  const layoutLeft = block.layout === 'summary' ? 'concept' : block.layout;
  const layoutRight = block.layout === 'title' ? 'concept' : block.layout;
  const first = [
    'scene ' + layoutLeft,
    ...otherLines,
    'narration: ' + split.left,
    ...leftVisuals,
  ];
  const second = [
    'scene ' + layoutRight,
    'narration: ' + split.right,
    ...rightVisuals,
  ];
  return [first, second];
}

function parseBlocks(lines) {
  const starts = [];
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].trim().match(SCENE);
    if (m) starts.push({ index: i, layout: m[1].toLowerCase() });
  }
  return starts.map((item, i) => ({
    layout: item.layout,
    lines: lines.slice(item.index + 1, starts[i + 1]?.index ?? lines.length),
  }));
}

function sceneBounds(target) {
  const duration = Math.max(30, Number(target) || 120);
  return {
    min: Math.max(4, Math.floor(duration / 30)),
    max: Math.min(24, Math.max(Math.max(4, Math.floor(duration / 30)), Math.ceil(duration / 15))),
  };
}

/**
 * @returns { {script: string, repairs: object[], unresolved: string[]} }
 */
export function repairWhiteboardStructure(source, options = {}) {
  if (typeof source !== 'string' || !source.trim()) {
    return { script: source, repairs: [], unresolved: ['script is empty'] };
  }
  const topic = String(options.topic || '').replace(/[\r\n]+/g, ' ').trim().slice(0, 120);
  const subject = SUBJECTS.has(String(options.subject || '').toLowerCase())
    ? String(options.subject).toLowerCase()
    : 'general';
  const { min, max } = sceneBounds(options.targetDurationSeconds);
  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  const repairs = [];
  const unresolved = [];
  const meta = new Map();
  for (const line of lines) {
    const m = line.match(META);
    if (m && !meta.has(m[1].toLowerCase())) meta.set(m[1].toLowerCase(), m[2].trim());
  }
  const titleLineIndex = lines.findIndex((line) => /^\s*@title\b/i.test(line));
  if (!String(meta.get('title') || '').trim()) {
    const title = topic || 'Whiteboard Explainer';
    if (titleLineIndex >= 0) {
      lines[titleLineIndex] = '@title ' + title;
      repairs.push({ type: 'repair-empty-title-header' });
    } else {
      lines.unshift('@title ' + title);
      repairs.push({ type: 'insert-title-header' });
    }
  }

  const subjectLineIndex = lines.findIndex((line) => /^\s*@subject\b/i.test(line));
  const requestedSubject = SUBJECTS.has(String(options.subject || '').toLowerCase())
    ? String(options.subject).toLowerCase()
    : 'general';
  const existingSubject = String(meta.get('subject') || '').toLowerCase();
  if (!SUBJECTS.has(existingSubject) || (options.subject && existingSubject !== requestedSubject)) {
    if (subjectLineIndex >= 0) {
      lines[subjectLineIndex] = '@subject ' + requestedSubject;
      repairs.push({ type: 'repair-subject-header', subject: requestedSubject });
    } else {
      const currentTitleIndex = lines.findIndex((line) => /^\s*@title\b/i.test(line));
      lines.splice(currentTitleIndex >= 0 ? currentTitleIndex + 1 : 0, 0, '@subject ' + requestedSubject);
      repairs.push({ type: 'insert-subject-header', subject: requestedSubject });
    }
  }

  let blocks = parseBlocks(lines);
  if (!blocks.length) {
    unresolved.push('no scene blocks; no narration-safe scene can be synthesized');
    return { script: lines.join('\n'), repairs, unresolved };
  }
  if (blocks.length > 1) {
    if (blocks[0].layout !== 'title') {
      blocks[0].layout = 'title';
      repairs.push({ type: 'promote-first-scene-to-title' });
    }
    if (blocks[blocks.length - 1].layout !== 'summary') {
      blocks[blocks.length - 1].layout = 'summary';
      repairs.push({ type: 'promote-final-scene-to-summary' });
    }
  }

  // Split only when the existing narration contains a safe sentence boundary
  // and existing synced visuals can be assigned to both halves.
  while (blocks.length < min && blocks.length < max) {
    let candidate = -1;
    let candidateSize = 0;
    let candidateSplit = null;
    for (let i = 0; i < blocks.length; i++) {
      const narration = blocks[i].lines.map((line) => line.match(NARRATION)?.[1] || '').filter(Boolean).join(' ');
      const size = words(narration).length;
      if (size <= candidateSize) continue;
      const split = splitBlock(blocks[i]);
      if (split) {
        candidate = i;
        candidateSize = size;
        candidateSplit = split;
      }
    }
    if (candidate < 0 || !candidateSplit) {
      unresolved.push('duration requires at least ' + min + ' scenes, but only ' + blocks.length + ' exist and no further narration-safe split is possible');
      break;
    }
    const original = blocks[candidate];
    const leftLayout = candidateSplit[0][0].replace(/^scene\s+/i, '');
    const rightLayout = candidateSplit[1][0].replace(/^scene\s+/i, '');
    blocks.splice(candidate, 1,
      { layout: leftLayout, lines: candidateSplit[0].slice(1) },
      { layout: rightLayout, lines: candidateSplit[1].slice(1) },
    );
    repairs.push({ type: 'split-long-scene-at-sentence-boundary', originalLayout: original.layout, resultingSceneCount: blocks.length });
    // The first/last layout contract is restored after all splits.
    if (blocks[0].layout !== 'title') blocks[0].layout = 'title';
    if (blocks[blocks.length - 1].layout !== 'summary') blocks[blocks.length - 1].layout = 'summary';
  }

  if (blocks.length === 1) {
    unresolved.push('at least two scenes are required to provide distinct title and summary scenes');
  }
  if (blocks.length > max) {
    unresolved.push('script has ' + blocks.length + ' scenes; maximum for this duration is ' + max + '; scenes were not merged because that would rewrite teaching structure');
  }
  const output = [];
  for (const block of blocks) output.push('scene ' + block.layout, ...block.lines);
  return { script: output.length ? lines.slice(0, lines.findIndex((line) => /^\s*scene\s+/i.test(line))).concat(output).join('\n') : lines.join('\n'), repairs, unresolved };
}
