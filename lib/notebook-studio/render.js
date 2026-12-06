import sharp from 'sharp';
import { textToSvg, variationPlugin } from 'tegaki/core';
import atma from 'tegaki/fonts/atma';

/*
 * Notebook Studio renderer.
 *
 * Handwriting is drawn with tegaki (stroke-based handwriting SVG) and composited
 * onto ruled paper with sharp. Key rules this file depends on:
 *
 *  - tegaki's size option is `fontSize` (px). `size` is silently ignored and
 *    everything is drawn at 100px.
 *  - Every text run is drawn with `crop: false` so its SVG box is the font's
 *    layout box, which makes the baseline position a pure function of the font
 *    metrics. That is what lets text sit exactly on the ruled lines.
 *  - tegaki draws nothing for characters the font has no strokes for, and uses a
 *    half-em gap for them. We therefore normalise symbols, draw superscripts,
 *    subscripts and arrows ourselves, and measure/wrap with the font's real
 *    advance widths.
 */

const WIDTH = 1200;
const HEIGHT = 1600;
const FONT = atma;
const UPM = FONT.unitsPerEm;
const ASC = FONT.ascender;
const DESC = FONT.descender;
const GLYPHS = FONT.glyphData;

// Colour themes. `blue` is the original ballpoint look and is the default, so existing output is
// unchanged. Other themes recolour the ink and add a cycle of highlighter colours: each PART heading
// gets the next marker colour, which is what gives the multi-colour textbook feel.
const THEMES = {
  blue: { ink: '#1b3596', heading: '#1b3596', note: '#b3262d', answer: '#17634a', markers: null, accent: null, tint: null },
  green: { ink: '#1d3f8f', heading: '#14663a', note: '#b3262d', answer: '#17634a', markers: ['#8fe0a8', '#ffe28a', '#f9b4d2', '#8ed3f7'], accent: '#2fa862', tint: '#eefaf1' },
  orange: { ink: '#1b3596', heading: '#c2410c', note: '#b3262d', answer: '#17634a', markers: ['#ffc98a', '#8ed3f7', '#ffe28a', '#f9b4d2'], accent: '#f08a24', tint: '#fff4e8' },
  purple: { ink: '#1b3596', heading: '#6d28d9', note: '#b3262d', answer: '#17634a', markers: ['#d8b4fe', '#ffe28a', '#8ed3f7', '#f9b4d2'], accent: '#8b5cf6', tint: '#f6f0ff' },
  red: { ink: '#1b3596', heading: '#b3262d', note: '#7c2d12', answer: '#17634a', markers: ['#fbb4b4', '#ffe28a', '#8ed3f7', '#8fe0a8'], accent: '#e0525a', tint: '#fff0f0' },
  teal: { ink: '#1b3596', heading: '#0f766e', note: '#b3262d', answer: '#17634a', markers: ['#8eeadc', '#ffe28a', '#f9b4d2', '#8ed3f7'], accent: '#14b8a6', tint: '#ecfdfa' },
};
const SUBJECT_THEMES = [
  [/bio/i, 'green'], [/chem/i, 'purple'], [/phys/i, 'orange'], [/math|further/i, 'teal'],
  [/english|literature|lit\b/i, 'red'], [/econ|commerce|account|government|history|crk|irk|geograph/i, 'orange'],
];

export function resolveTheme(key, subject) {
  let name = key;
  if (key === 'auto') {
    const hit = SUBJECT_THEMES.find(([re]) => re.test(String(subject || '')));
    name = hit ? hit[1] : 'blue';
  }
  return THEMES[name] || THEMES.blue;
}

const SPACE_EM = 0.27; // handwriting word gap (tegaki's own fallback would be 0.5em)
const SCRIPT_SCALE = 0.66; // superscript / subscript size
const BODY_PLUGINS = [variationPlugin({ amount: 0.07 })];
const HEAD_PLUGINS = [variationPlugin({ amount: 0.05 })];

const LEFT = 70;
const CONTENT_RIGHT = 1150;
const GRID_TOP = 104; // y of the first ruled line; every header/body baseline snaps to the grid
const FOOTER_RULE_Y = 1512;
const LAST_BASELINE_Y = 1490;
const PAGE_BOTTOM = 1590;

// With a contact banner (1-3 lines) the footer grows upward and the body area ends earlier.
function footerGeometry(lineCount) {
  if (!lineCount) return { ruleY: FOOTER_RULE_Y, lastBaseline: LAST_BASELINE_Y, brandBase: 1568, pillY: 0, pillH: 0 };
  const pillH = 18 + lineCount * 40;
  const pillY = PAGE_BOTTOM - pillH;
  const brandBase = pillY - 14;
  const ruleY = brandBase - 46;
  return { ruleY, lastBaseline: ruleY - 24, brandBase, pillY, pillH };
}

// Largest handwriting that fits wins, so short notes are big and readable on a phone
// and longer notes step down. The ruled-paper pitch follows the chosen size.
const LAYOUTS = {
  xl: { body: 44, head: 46, sub: 44, title: 50, pitch: 60, lift: 11 },
  large: { body: 40, head: 42, sub: 40, title: 46, pitch: 55, lift: 10 },
  normal: { body: 36, head: 38, sub: 36, title: 42, pitch: 50, lift: 9 },
  compact: { body: 32, head: 34, sub: 32, title: 38, pitch: 44, lift: 8 },
  tiny: { body: 29, head: 31, sub: 29, title: 35, pitch: 40, lift: 7 }, // last resort for content-rich pages
};

/* ------------------------------------------------------------------ text */

function cleanText(value = '') {
  return String(value)
    .replace(/<\/?[a-zA-Z][^>]*>/g, '') // real HTML tags only: keep "a < b and c > d"
    .replace(/\*\*(\S(?:.*?\S)?)\*\*/g, '$1')
    .replace(/(?<![\w*])\*(\S(?:.*?\S)?)\*(?![\w*])/g, '$1') // markdown emphasis only: keep "5 * 3"
    .replace(/ /g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const SYMBOL_MAP = {
  '−': '-', '–': '-', '—': '-', '‐': '-', '‑': '-',
  '×': 'x', '✕': 'x', '÷': '/', '⁄': '/',
  '‘': "'", '’': "'", '“': '"', '”': '"',
  '…': '...', '•': '-', '·': '.', '∙': '.',
  '½': '1/2', '¼': '1/4', '¾': '3/4',
  '≈': '~', '≤': '<=', '≥': '>=', '≠': '!=',
  '√': 'sqrt', 'π': 'pi', 'Δ': 'Delta', 'θ': 'theta',
  '±': '+/-', 'µ': 'u', 'μ': 'u', 'Ω': 'Omega', 'λ': 'lambda',
  'α': 'alpha', 'β': 'beta', 'γ': 'gamma',
  '°': '^o',
};

const SUP_CHARS = { '⁰': '0', '¹': '1', '²': '2', '³': '3', '⁴': '4', '⁵': '5', '⁶': '6', '⁷': '7', '⁸': '8', '⁹': '9', '⁺': '+', '⁻': '-' };
const SUB_CHARS = { '₀': '0', '₁': '1', '₂': '2', '₃': '3', '₄': '4', '₅': '5', '₆': '6', '₇': '7', '₈': '8', '₉': '9', '₊': '+', '₋': '-' };

function normalizeSymbols(text) {
  return text
    .replace(/[⁰¹²³⁴-⁻]+/g, (m) => `^{${[...m].map((c) => SUP_CHARS[c] ?? '').join('')}}`)
    .replace(/[₀-₋]+/g, (m) => `_{${[...m].map((c) => SUB_CHARS[c] ?? '').join('')}}`)
    .replace(/[↔⇌⇄]/g, ' <-> ')
    .replace(/\s*(?:→|⟶|➔|⇒|->|=>)\s*/g, ' -> ')
    .replace(/[−–—‐‑×✕÷⁄‘’“”…•·∙½¼¾≈≤≥≠√πΔθ±µμΩλαβγ°]/g, (c) => SYMBOL_MAP[c] ?? c);
}

const ELEMENTS = new Set('H He Li Be B C N O F Ne Na Mg Al Si P S Cl Ar K Ca Sc Ti V Cr Mn Fe Co Ni Cu Zn Ga Ge As Se Br Kr Rb Sr Y Zr Nb Mo Ag Cd In Sn Sb Te I Xe Cs Ba La W Pt Au Hg Pb Bi U'.split(' '));

// "6CO2" -> 6 CO (sub 2).  Only words made entirely of real element symbols qualify,
// so ordinary words and labels such as "Q2" or "Paper2" are never touched.
function chemRuns(word) {
  const m = word.match(/^(\d*)((?:[A-Z][a-z]?\d*|\([A-Za-z0-9]+\)\d*)+)([.,;:!?)]*)$/);
  if (!m) return null;
  const body = m[2];
  const symbols = body.replace(/\([A-Za-z0-9]+\)/g, (g) => g.slice(1, -1)).match(/[A-Z][a-z]?/g) || [];
  if (!symbols.length || !symbols.every((s) => ELEMENTS.has(s))) return null;
  if (!/(?:[A-Za-z)])(?:[2-9]|1\d)/.test(body)) return null;

  const runs = [];
  if (m[1]) runs.push({ text: m[1], mode: 'n' });
  let buffer = '';
  let digits = '';
  const flush = () => {
    if (buffer) runs.push({ text: buffer, mode: 'n' });
    if (digits) runs.push({ text: digits, mode: 'sub' });
    buffer = '';
    digits = '';
  };
  let prev = '';
  for (const ch of body) {
    if (/\d/.test(ch) && /[A-Za-z)]/.test(prev || (digits ? 'x' : ''))) {
      digits += ch;
    } else if (/\d/.test(ch) && digits) {
      digits += ch;
    } else {
      if (digits) flush();
      buffer += ch;
    }
    prev = ch;
  }
  flush();
  if (m[3]) runs.push({ text: m[3], mode: 'n' });
  return runs;
}

const SCRIPT_RE_SOURCE = '\\^(\\{[^}]*\\}|[+-]?\\d+|[+-]|[A-Za-z])|_(\\{[^}]*\\}|\\d+)';

function splitScripts(word) {
  const re = new RegExp(SCRIPT_RE_SOURCE, 'g');
  const runs = [];
  let last = 0;
  let match;
  while ((match = re.exec(word))) {
    if (match.index > last) runs.push({ text: word.slice(last, match.index), mode: 'n' });
    const isSup = match[0][0] === '^';
    let body = match[1] ?? match[2];
    if (body.startsWith('{')) body = body.slice(1, -1);
    if (body) runs.push({ text: body, mode: isSup ? 'sup' : 'sub' });
    last = match.index + match[0].length;
  }
  if (last < word.length) runs.push({ text: word.slice(last), mode: 'n' });
  return runs;
}

// Drop characters the handwriting font cannot draw (tegaki would leave a blank gap).
function drawable(text, dropped) {
  let out = '';
  for (const ch of Array.from(text)) {
    if (GLYPHS[ch]) out += ch;
    else if (/\s/.test(ch)) continue;
    else dropped.add(ch);
  }
  return out;
}

function wordRuns(word, dropped) {
  if (word === '->') return [{ arrow: 'right' }];
  if (word === '<->') return [{ arrow: 'both' }];
  const runs = chemRuns(word) || splitScripts(word);
  return runs
    .map((run) => ({ ...run, text: drawable(run.text, dropped) }))
    .filter((run) => run.text);
}

function textToWords(text, dropped) {
  return normalizeSymbols(cleanText(text))
    .split(' ')
    .filter(Boolean)
    .map((word) => wordRuns(word, dropped))
    .filter((runs) => runs.length);
}

/* --------------------------------------------------------------- metrics */

function advanceEm(ch) {
  const glyph = GLYPHS[ch];
  return glyph?.w != null ? glyph.w / UPM : 0.5;
}

function textWidth(text, size) {
  let em = 0;
  for (const ch of Array.from(text)) em += advanceEm(ch);
  return em * size;
}

function arrowWidth(size) {
  return size * 1.25;
}

function runWidth(run, size) {
  if (run.arrow) return arrowWidth(size);
  return textWidth(run.text, run.mode === 'n' ? size : size * SCRIPT_SCALE);
}

function wordWidth(runs, size) {
  return runs.reduce((sum, run) => sum + runWidth(run, size), 0);
}

function lineWidth(words, size) {
  if (!words.length) return 0;
  return words.reduce((sum, word) => sum + wordWidth(word, size), 0) + (words.length - 1) * SPACE_EM * size;
}

// With crop:false tegaki's box is padded by 0.2em horizontally and the glyph's
// ascender line sits at `padV`; the baseline is `ascender` below that.
function glyphBox(size) {
  const emHeight = ((ASC - DESC) / UPM) * size;
  const padV = Math.max(0.2 * size, (1.8 * size - emHeight) / 2);
  return { padH: 0.2 * size, baseline: padV + (ASC / UPM) * size };
}

function wrapWords(words, maxWidth, size) {
  const lines = [];
  let line = [];
  for (const word of words) {
    const candidate = [...line, word];
    if (line.length && lineWidth(candidate, size) > maxWidth) {
      lines.push(line);
      line = [word];
    } else {
      line = candidate;
    }
  }
  if (line.length) lines.push(line);
  return lines;
}

/* --------------------------------------------------------------- drawing */

const r2 = (n) => Math.round(n * 100) / 100;

function hash(n) {
  let x = (n | 0) + 0x9e3779b9;
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967295;
}

function inkSvg(text, size, color, plugins, seed) {
  const svg = textToSvg(text, FONT, { mode: 'static', fontSize: size, color, crop: false, plugins, seed, segmentSize: 2.5 });
  return svg.replace(/^\s*<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '');
}

function arrowMarkup(kind, x, baseline, size, color) {
  const w = arrowWidth(size);
  const y = baseline - size * 0.27;
  const x0 = x + size * 0.12;
  const x1 = x + w - size * 0.12;
  const head = size * 0.2;
  const sw = r2(Math.max(2.2, size * 0.065));
  let d = `M ${r2(x0)} ${r2(y + 0.6)} Q ${r2((x0 + x1) / 2)} ${r2(y - 1.4)} ${r2(x1)} ${r2(y)}`;
  d += ` M ${r2(x1 - head)} ${r2(y - head * 0.85)} L ${r2(x1)} ${r2(y)} L ${r2(x1 - head)} ${r2(y + head * 0.85)}`;
  if (kind === 'both') d += ` M ${r2(x0 + head)} ${r2(y - head * 0.85)} L ${r2(x0)} ${r2(y + 0.6)} L ${r2(x0 + head)} ${r2(y + head * 0.85)}`;
  return `<path d="${d}" fill="none" stroke="${color}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"/>`;
}

function drawLine(words, x, baseline, size, color, plugins, seedBase) {
  const parts = [];
  let cx = x;
  words.forEach((word, wi) => {
    word.forEach((run, ri) => {
      if (run.arrow) {
        parts.push(arrowMarkup(run.arrow, cx, baseline, size, color));
      } else {
        const runSize = run.mode === 'n' ? size : size * SCRIPT_SCALE;
        const runBase = baseline + (run.mode === 'sup' ? -0.4 * size : run.mode === 'sub' ? 0.14 * size : 0);
        const box = glyphBox(runSize);
        const seed = seedBase * 131 + wi * 17 + ri * 5;
        // Drawn twice, half a pixel apart, so the pen line has the weight of a real ballpoint.
        const ink = inkSvg(run.text, runSize, color, plugins, seed);
        parts.push(`<g transform="translate(${r2(cx - box.padH)} ${r2(runBase - box.baseline)})">${ink}<g transform="translate(0.7 0.35)">${ink}</g></g>`);
      }
      cx += runWidth(run, size);
    });
    cx += SPACE_EM * size;
  });
  return parts.join('');
}

/* --------------------------------------------------------------- palette */

function templatePalette(template) {
  if (template === 'premium') return {
    paper: '#fcfdff', line: '#7ea8de', margin: '#8db5e6', marker: '#86cdf6', secondary: '#eef6fd',
  };
  if (template === 'revision') return {
    paper: '#fffffc', line: '#7fa6d6', margin: '#8fb2dc', marker: '#7cc7f2', secondary: '#eff6fb',
  };
  return {
    paper: '#fdfdff', line: '#6f9fdc', margin: '#86afe3', marker: '#7fcaf3', secondary: '#eef5fd',
  };
}

/* ---------------------------------------------------------------- blocks */

const ALLOWED_TYPES = new Set(['heading', 'subheading', 'paragraph', 'bullet', 'numbered', 'definition', 'example', 'formula', 'question', 'answer', 'note', 'keypoint', 'examfocus', 'flow', 'table', 'image', 'diagram', 'mindmap']);

function normalizeBlocks(sections, content) {
  if (Array.isArray(sections) && sections.length) {
    return sections.slice(0, 24).map((section) => {
      const type = ALLOWED_TYPES.has(section?.type) ? section.type : 'paragraph';
      const block = { type, text: cleanText(section?.text || section?.label || '') };
      if (type === 'flow') block.steps = (Array.isArray(section.steps) ? section.steps : []).map(cleanText).filter(Boolean);
      if (type === 'table') {
        block.header = (Array.isArray(section.header) ? section.header : []).map(cleanText);
        block.rows = Array.isArray(section.rows) ? section.rows : [];
      }
      if (type === 'image') Object.assign(block, { dataUri: section.dataUri, imgW: section.imgW, imgH: section.imgH, credit: section.credit });
      if (type === 'diagram') Object.assign(block, { dataUri: section.dataUri, imgW: section.imgW, imgH: section.imgH, pins: Array.isArray(section.pins) ? section.pins : [] });
      if (type === 'mindmap') {
        block.branches = (Array.isArray(section.branches) ? section.branches : [])
          .map((b) => ({ label: cleanText(b?.label || ''), note: cleanText(b?.note || '') }))
          .filter((b) => b.label);
      }
      return block;
    }).filter((block) => {
      if (block.type === 'flow') return block.steps.length >= 2;
      if (block.type === 'table') return block.header.length >= 2 && block.rows.length > 0;
      if (block.type === 'image' || block.type === 'diagram') return Boolean(block.dataUri && block.imgW && block.imgH);
      if (block.type === 'mindmap') return Boolean(block.text && block.branches.length >= 3);
      return block.text;
    });
  }

  // Backward compatibility for older content records that only contain a text body.
  return String(content || '').split(/\n+/).map((line) => cleanText(line)).filter(Boolean).map((line) => {
    if (/^\d+[.)]\s/.test(line)) return { type: 'numbered', text: line.replace(/^\d+[.)]\s*/, '') };
    if (/^[•*-]\s*/.test(line)) return { type: 'bullet', text: line.replace(/^[•*-]\s*/, '') };
    if (/^(definition|examples?|key points?|answer|explanation|note):/i.test(line)) return { type: 'subheading', text: line };
    return { type: 'paragraph', text: line };
  });
}

const OPTION_RE = /^[A-Da-d][).:]\s/;

/* -------------------------------------------------------------- diagrams */

// Flow diagrams, comparison tables and pictures are measured in whole ruled rows so the text that
// follows them stays on the lines.
const DIAGRAM_X = 84;
const DIAGRAM_W = CONTENT_RIGHT + 6 - DIAGRAM_X;
const IMAGE_ROWS = 5;

function measureFlow(block, cfg, dropped) {
  const steps = (block.steps || []).slice(0, 6);
  if (steps.length < 2) return null;
  const size = Math.max(24, cfg.body - 6);
  const lh = Math.round(size * 1.25);
  const perRow = steps.length <= 4 ? steps.length : Math.ceil(steps.length / 2);
  const gap = 54;
  const boxW = Math.floor((DIAGRAM_W - gap * (perRow - 1)) / perRow);
  const groups = [];
  for (let i = 0; i < steps.length; i += perRow) groups.push(steps.slice(i, i + perRow));
  const lines = groups.map((group) => group.map((step) => wrapWords(textToWords(step, dropped), boxW - 28, size)));
  const heights = lines.map((group) => Math.max(...group.map((l) => l.length), 1) * lh + 28);
  const rowGap = 44;
  const px = heights.reduce((a, b) => a + b, 0) + rowGap * (groups.length - 1);
  return { kind: 'flow', size, lh, perRow, gap, boxW, groups, lines, heights, rowGap, px, rowSpan: Math.ceil((px + 18) / cfg.pitch) };
}

function measureTable(block, cfg, dropped) {
  const header = (block.header || []).slice(0, 4);
  const cols = header.length;
  if (cols < 2) return null;
  const rows = (block.rows || []).slice(0, 6).map((row) => {
    const cells = Array.isArray(row) ? row.map(cleanText) : [];
    while (cells.length < cols) cells.push('');
    return cells.slice(0, cols);
  });
  if (!rows.length) return null;
  const size = Math.max(24, cfg.body - 6);
  const lh = Math.round(size * 1.25);
  const colW = Math.floor(DIAGRAM_W / cols);
  const wrapCell = (text) => wrapWords(textToWords(text, dropped), colW - 24, size);
  const headLines = header.map(wrapCell);
  const bodyLines = rows.map((row) => row.map(wrapCell));
  const rowHeight = (cells) => Math.max(...cells.map((l) => Math.max(l.length, 1))) * lh + 18;
  const heights = [rowHeight(headLines), ...bodyLines.map(rowHeight)];
  const px = heights.reduce((a, b) => a + b, 0);
  return { kind: 'table', size, lh, colW, cols, grid: [headLines, ...bodyLines], heights, px, rowSpan: Math.ceil((px + 18) / cfg.pitch) };
}

function measureImage(block, cfg) {
  if (!block.dataUri || !block.imgW || !block.imgH) return null;
  const maxH = IMAGE_ROWS * cfg.pitch - 24;
  const maxW = 760;
  const scale = Math.min(maxW / block.imgW, maxH / block.imgH);
  return { kind: 'image', w: Math.round(block.imgW * scale), h: Math.round(block.imgH * scale), dataUri: block.dataUri, caption: block.text, credit: block.credit, rowSpan: IMAGE_ROWS + 1 };
}

const DIAGRAM_MAX_ROWS = 10;
const LABEL_COL_W = 250;

// A labelled illustration: the picture in the middle, labels in a column on each side, with a leader
// line from every label to the point on the picture where the part is.
function measureDiagram(block, cfg, dropped) {
  if (!block.dataUri || !block.imgW || !block.imgH) return null;
  const pins = (block.pins || []).slice(0, 8);
  const labelled = pins.length >= 2;
  const maxW = labelled ? DIAGRAM_W - 2 * LABEL_COL_W - 60 : 760;
  const maxH = DIAGRAM_MAX_ROWS * cfg.pitch - 28;
  const scale = Math.min(maxW / block.imgW, maxH / block.imgH);
  const w = Math.round(block.imgW * scale);
  const h = Math.round(block.imgH * scale);
  const areaRows = Math.ceil((h + 28) / cfg.pitch);
  const areaH = areaRows * cfg.pitch;
  const size = Math.max(22, cfg.body - 6);
  const lh = Math.round(size * 1.2);
  const oy = (areaH - h) / 2;

  const sides = { L: [], R: [] };
  pins.forEach((pin) => {
    const tx = (Number(pin.x) / 1000) * w;
    const ty = oy + (Number(pin.y) / 1000) * h;
    const lines = wrapWords(textToWords(cleanText(pin.text), dropped), LABEL_COL_W - 10, size);
    sides[tx < w / 2 ? 'L' : 'R'].push({ tx, ty, lines, h: Math.max(lines.length, 1) * lh, y: ty - (Math.max(lines.length, 1) * lh) / 2 });
  });
  // Spread each column so labels never overlap, then keep them inside the picture area.
  for (const key of ['L', 'R']) {
    const col = sides[key].sort((a, b) => a.ty - b.ty);
    let cursor = 0;
    col.forEach((item) => { item.y = Math.max(item.y, cursor); cursor = item.y + item.h + 10; });
    const overflow = cursor - 10 - (areaH - 4);
    if (overflow > 0) {
      let limit = areaH - 4;
      for (let i = col.length - 1; i >= 0; i--) { col[i].y = Math.min(col[i].y, limit - col[i].h); limit = col[i].y - 10; }
    }
    col.forEach((item) => { item.y = Math.max(0, item.y); });
  }
  return { kind: 'diagram', w, h, oy, areaH, size, lh, labelled, sides, dataUri: block.dataUri, caption: block.text, rowSpan: areaRows + 1 };
}

// A mind map: the topic in the centre, short branches either side with a one-line explanation each.
function measureMindmap(block, cfg, dropped) {
  const branches = (block.branches || []).slice(0, 8);
  if (!block.text || branches.length < 3) return null;
  const boxW = 340;
  const gap = 60;
  const centreW = DIAGRAM_W - 2 * boxW - 2 * gap;
  const labelSize = Math.max(24, cfg.body - 4);
  const noteSize = Math.max(21, cfg.body - 9);
  const noteLh = Math.round(noteSize * 1.22);
  const boxes = branches.map((branch) => {
    const labelWords = textToWords(branch.label, dropped);
    const noteLines = branch.note ? wrapWords(textToWords(branch.note, dropped), boxW - 28, noteSize) : [];
    return { labelWords, noteLines, h: Math.round(labelSize * 1.3) + noteLines.length * noteLh + 20 };
  });
  const rightCount = Math.ceil(boxes.length / 2);
  const cols = { R: boxes.slice(0, rightCount), L: boxes.slice(rightCount) };
  const colGap = 16;
  const colHeight = (col) => col.reduce((sum, b) => sum + b.h, 0) + colGap * Math.max(0, col.length - 1);
  const px = Math.max(colHeight(cols.R), colHeight(cols.L), 120);
  const centreLines = wrapWords(textToWords(cleanText(block.text), dropped), centreW - 50, labelSize + 4);
  return { kind: 'mindmap', boxW, gap, centreW, labelSize, noteSize, noteLh, cols, colGap, colHeight, centreLines, px, rowSpan: Math.ceil((px + 18) / cfg.pitch) };
}

function arrowLine(x0, y, x1, color) {
  const head = 11;
  return `<path d="M ${r2(x0)} ${r2(y)} L ${r2(x1)} ${r2(y)} M ${r2(x1 - head)} ${r2(y - head * 0.8)} L ${r2(x1)} ${r2(y)} L ${r2(x1 - head)} ${r2(y + head * 0.8)}" fill="none" stroke="${color}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>`;
}

function drawDiagram(item, ctx) {
  const { deco, text, T, palette, markerList, top, firstRule, cfg, index } = ctx;
  const m = item.diagram;
  if (m.kind === 'flow') {
    let y = top + 6;
    m.lines.forEach((group, gi) => {
      const h = m.heights[gi];
      group.forEach((cellLines, i) => {
        const bx = DIAGRAM_X + i * (m.boxW + m.gap);
        const fill = markerList[(gi * m.perRow + i) % markerList.length];
        deco.push(`<rect x="${r2(bx)}" y="${r2(y)}" width="${m.boxW}" height="${h}" rx="16" fill="#ffffff"/>`);
        deco.push(`<rect x="${r2(bx)}" y="${r2(y)}" width="${m.boxW}" height="${h}" rx="16" fill="${fill}" opacity=".55" stroke="${T.heading}" stroke-width="2.4"/>`);
        const blockH = cellLines.length * m.lh;
        cellLines.forEach((words, k) => {
          const w = lineWidth(words, m.size);
          const baseline = y + (h - blockH) / 2 + m.size * 0.84 + k * m.lh;
          text.push(drawLine(words, bx + (m.boxW - w) / 2, baseline, m.size, T.ink, BODY_PLUGINS, 500 + index * 7 + gi * 31 + i * 5 + k));
        });
        if (i < group.length - 1) deco.push(arrowLine(bx + m.boxW + 8, y + h / 2, bx + m.boxW + m.gap - 8, T.heading));
      });
      if (gi < m.lines.length - 1) {
        const x1 = DIAGRAM_X + (group.length - 1) * (m.boxW + m.gap) + m.boxW / 2;
        const x2 = DIAGRAM_X + m.boxW / 2;
        const yTop = y + h + 4;
        const yMid = y + h + m.rowGap / 2;
        const yEnd = y + h + m.rowGap - 4;
        deco.push(`<path d="M ${r2(x1)} ${r2(yTop)} L ${r2(x1)} ${r2(yMid)} L ${r2(x2)} ${r2(yMid)} L ${r2(x2)} ${r2(yEnd)} M ${r2(x2 - 9)} ${r2(yEnd - 11)} L ${r2(x2)} ${r2(yEnd)} L ${r2(x2 + 9)} ${r2(yEnd - 11)}" fill="none" stroke="${T.heading}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>`);
      }
      y += h + m.rowGap;
    });
  } else if (m.kind === 'table') {
    let y = top + 6;
    m.grid.forEach((rowCells, ri) => {
      const h = m.heights[ri];
      rowCells.forEach((cellLines, ci) => {
        const cx = DIAGRAM_X + ci * m.colW;
        const fill = ri === 0 ? markerList[0] : ri % 2 === 0 ? (palette.secondary || '#eef5fd') : '#ffffff';
        deco.push(`<rect x="${r2(cx)}" y="${r2(y)}" width="${m.colW}" height="${h}" fill="${fill}" opacity="${ri === 0 ? 0.7 : 0.95}" stroke="${T.heading}" stroke-width="1.8"/>`);
        cellLines.forEach((words, k) => {
          const baseline = y + 9 + m.size * 0.84 + k * m.lh;
          const heading = ri === 0 || ci === 0;
          text.push(drawLine(words, cx + 12, baseline, m.size, heading ? T.heading : T.ink, heading ? HEAD_PLUGINS : BODY_PLUGINS, 600 + index * 11 + ri * 13 + ci * 3 + k));
        });
      });
      y += h;
    });
  } else if (m.kind === 'mindmap') {
    const cy = top + 6 + m.px / 2;
    const cx = DIAGRAM_X + DIAGRAM_W / 2;
    const leftX = DIAGRAM_X;
    const rightX = DIAGRAM_X + DIAGRAM_W - m.boxW;
    const centreH = Math.max(86, m.centreLines.length * Math.round((m.labelSize + 4) * 1.25) + 34);
    // branches first, so the connecting curves sit underneath the boxes
    const placed = [];
    for (const [key, col] of [['R', m.cols.R], ['L', m.cols.L]]) {
      let y = top + 6 + (m.px - m.colHeight(col)) / 2;
      col.forEach((box, i) => {
        const bx = key === 'R' ? rightX : leftX;
        placed.push({ key, box, bx, y, i });
        y += box.h + m.colGap;
      });
    }
    placed.forEach(({ key, box, bx, y }) => {
      const x0 = key === 'R' ? cx + m.centreW / 2 - 10 : cx - m.centreW / 2 + 10;
      const x1 = key === 'R' ? bx : bx + m.boxW;
      const y1 = y + box.h / 2;
      deco.push(`<path d="M ${r2(x0)} ${r2(cy)} C ${r2(x0 + (x1 - x0) * 0.55)} ${r2(cy)}, ${r2(x0 + (x1 - x0) * 0.45)} ${r2(y1)}, ${r2(x1)} ${r2(y1)}" fill="none" stroke="${T.heading}" stroke-width="2.8" stroke-linecap="round"/>`);
    });
    placed.forEach(({ box, bx, y, i, key }, n) => {
      const fill = markerList[n % markerList.length];
      deco.push(`<rect x="${r2(bx)}" y="${r2(y)}" width="${m.boxW}" height="${box.h}" rx="14" fill="#ffffff"/>`);
      deco.push(`<rect x="${r2(bx)}" y="${r2(y)}" width="${m.boxW}" height="${box.h}" rx="14" fill="${fill}" opacity=".45" stroke="${T.heading}" stroke-width="2.2"/>`);
      text.push(drawLine(box.labelWords, bx + 14, y + 8 + m.labelSize * 0.86, m.labelSize, T.heading, HEAD_PLUGINS, 800 + index * 17 + n));
      box.noteLines.forEach((words, k) => {
        text.push(drawLine(words, bx + 14, y + 8 + Math.round(m.labelSize * 1.3) + m.noteSize * 0.84 + k * m.noteLh, m.noteSize, T.ink, BODY_PLUGINS, 850 + index * 17 + n * 5 + k));
      });
    });
    deco.push(`<ellipse cx="${r2(cx)}" cy="${r2(cy)}" rx="${r2(m.centreW / 2)}" ry="${r2(centreH / 2)}" fill="#ffffff"/>`);
    deco.push(`<ellipse cx="${r2(cx)}" cy="${r2(cy)}" rx="${r2(m.centreW / 2)}" ry="${r2(centreH / 2)}" fill="${markerList[0]}" opacity=".75" stroke="${T.heading}" stroke-width="3"/>`);
    const clh = Math.round((m.labelSize + 4) * 1.25);
    m.centreLines.forEach((words, k) => {
      const w = lineWidth(words, m.labelSize + 4);
      const baseline = cy - (m.centreLines.length * clh) / 2 + (m.labelSize + 4) * 0.86 + k * clh;
      text.push(drawLine(words, cx - w / 2, baseline, m.labelSize + 4, T.heading, HEAD_PLUGINS, 900 + index + k));
    });
  } else if (m.kind === 'diagram') {
    const cx = DIAGRAM_X + DIAGRAM_W / 2;
    const ix = cx - m.w / 2;
    const iy = top + m.oy;
    deco.push(`<rect x="${r2(ix - 10)}" y="${r2(iy - 10)}" width="${m.w + 20}" height="${m.h + 20}" rx="10" fill="#ffffff" stroke="${T.heading}" stroke-width="3"/>`);
    deco.push(`<image x="${r2(ix)}" y="${r2(iy)}" width="${m.w}" height="${m.h}" preserveAspectRatio="xMidYMid meet" xlink:href="${m.dataUri}" href="${m.dataUri}"/>`);
    if (m.labelled) {
      for (const key of ['L', 'R']) {
        m.sides[key].forEach((item, n) => {
          const target = { x: ix + item.tx, y: top + item.ty };
          const colRight = ix - 22; // label column edge nearest the picture
          const anchorX = key === 'L' ? colRight : ix + m.w + 22;
          const anchorY = top + item.y + item.h / 2;
          deco.push(`<path d="M ${r2(anchorX)} ${r2(anchorY)} L ${r2(target.x)} ${r2(target.y)}" fill="none" stroke="${T.heading}" stroke-width="2.2" stroke-linecap="round"/>`);
          deco.push(`<circle cx="${r2(target.x)}" cy="${r2(target.y)}" r="5" fill="${T.heading}" stroke="#ffffff" stroke-width="1.6"/>`);
          item.lines.forEach((words, k) => {
            const w = lineWidth(words, m.size);
            const x = key === 'L' ? anchorX - 10 - w : anchorX + 10;
            const baseline = top + item.y + m.size * 0.84 + k * m.lh;
            text.push(drawLine(words, x, baseline, m.size, T.ink, BODY_PLUGINS, 1000 + index * 19 + n * 5 + k + (key === 'L' ? 0 : 400)));
          });
        });
      }
    }
    const captionText = `Fig: ${cleanText(m.caption || '')}`;
    const words = textToWords(captionText, new Set());
    let size = cfg.body - 4;
    while (lineWidth(words, size) > 1000 && size > 20) size -= 2;
    const w = lineWidth(words, size);
    text.push(drawLine(words, cx - w / 2, firstRule + (item.row + item.diagram.rowSpan - 1) * cfg.pitch - cfg.lift, size, T.heading, HEAD_PLUGINS, 1100 + index));
  } else if (m.kind === 'image') {
    const areaH = IMAGE_ROWS * cfg.pitch;
    const cx = DIAGRAM_X + DIAGRAM_W / 2;
    const ix = cx - m.w / 2;
    const iy = top + (areaH - m.h) / 2;
    deco.push(`<rect x="${r2(ix - 10)}" y="${r2(iy - 10)}" width="${m.w + 20}" height="${m.h + 20}" rx="8" fill="#ffffff" stroke="${T.heading}" stroke-width="3"/>`);
    deco.push(`<image x="${r2(ix)}" y="${r2(iy)}" width="${m.w}" height="${m.h}" preserveAspectRatio="xMidYMid meet" xlink:href="${m.dataUri}" href="${m.dataUri}"/>`);
    const captionText = `Fig: ${cleanText(m.caption || '')}${m.credit ? ` (${cleanText(m.credit)})` : ''}`;
    const words = textToWords(captionText, new Set());
    let size = cfg.body - 4;
    while (lineWidth(words, size) > 1000 && size > 20) size -= 2;
    const w = lineWidth(words, size);
    text.push(drawLine(words, cx - w / 2, firstRule + (item.row + IMAGE_ROWS) * cfg.pitch - cfg.lift, size, T.heading, HEAD_PLUGINS, 700 + index));
  }
}

function layoutContent(blocks, cfg, airy, dropped, firstRule, lastBaselineY = LAST_BASELINE_Y) {
  const capacity = Math.floor((lastBaselineY + cfg.lift - firstRule) / cfg.pitch) + 1;
  const rows = [];
  let row = 0;
  let numbered = 0;
  let prevWasHeading = true;

  for (let bi = 0; bi < blocks.length; bi++) {
    const block = blocks[bi];
    const type = block.type;
    const isHeading = type === 'heading' || type === 'subheading';
    if (airy && type === 'heading' && bi > 0 && !prevWasHeading) row += 1;

    if (type === 'flow' || type === 'table' || type === 'image' || type === 'diagram' || type === 'mindmap') {
      const measure = type === 'flow' ? measureFlow(block, cfg, dropped)
        : type === 'table' ? measureTable(block, cfg, dropped)
        : type === 'diagram' ? measureDiagram(block, cfg, dropped)
        : type === 'mindmap' ? measureMindmap(block, cfg, dropped)
        : measureImage(block, cfg);
      if (!measure) continue;
      rows.push({ type, diagram: measure, words: [], row, size: cfg.body, x: DIAGRAM_X, isOption: false, label: '', first: true, last: true, blockStart: row, blockLines: measure.rowSpan });
      row += measure.rowSpan;
      prevWasHeading = false;
      continue;
    }

    const isOption = type === 'bullet' && OPTION_RE.test(block.text);
    const size = type === 'heading' ? cfg.head : type === 'subheading' ? cfg.sub : cfg.body;
    const x = type === 'bullet' ? (isOption ? 122 : 128)
      : type === 'numbered' ? 114
      : type === 'definition' ? 96
      : type === 'formula' ? 96
      : type === 'keypoint' ? 132
      : type === 'examfocus' ? 132
      : LEFT;
    const maxWidth = CONTENT_RIGHT - x - (type === 'formula' ? 30 : 0);
    const lines = wrapWords(textToWords(block.text, dropped), maxWidth, size);
    if (!lines.length) continue;
    const label = type === 'numbered' ? `${++numbered}.` : '';
    const startRow = row;

    lines.forEach((words, index) => {
      rows.push({ type, words, row, size, x, isOption, label: index === 0 ? label : '', first: index === 0, last: index === lines.length - 1, blockStart: startRow, blockLines: lines.length });
      row += 1;
    });
    prevWasHeading = isHeading;
  }

  if (row > capacity) return null;
  return rows;
}

/* ----------------------------------------------------------------- paper */

function paperMarkup(palette, pitch) {
  const rules = [];
  for (let y = GRID_TOP; y <= HEIGHT; y += pitch) {
    rules.push(`<line x1="0" y1="${y}" x2="${WIDTH}" y2="${y}" stroke="${palette.line}" stroke-width="1.8" opacity=".85"/>`);
  }
  return `
    <defs>
      <radialGradient id="vignette" cx="50%" cy="48%" r="78%">
        <stop offset="65%" stop-color="#ffffff" stop-opacity="0"/>
        <stop offset="100%" stop-color="#8fa6bd" stop-opacity=".16"/>
      </radialGradient>
      <filter id="grain" x="0" y="0" width="100%" height="100%">
        <feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" seed="7" result="n"/>
        <feColorMatrix in="n" type="matrix" values="0 0 0 0 0.45  0 0 0 0 0.5  0 0 0 0 0.6  0 0 0 0.06 0"/>
      </filter>
      <filter id="marker" x="-5%" y="-30%" width="110%" height="160%">
        <feGaussianBlur stdDeviation="1.4"/>
      </filter>
    </defs>
    <rect width="${WIDTH}" height="${HEIGHT}" fill="${palette.paper}"/>
    <rect width="${WIDTH}" height="${HEIGHT}" filter="url(#grain)"/>
    ${rules.join('')}
    <line x1="46" y1="0" x2="46" y2="${HEIGHT}" stroke="${palette.margin}" stroke-width="2.4" opacity=".9"/>
    <rect width="${WIDTH}" height="${HEIGHT}" fill="url(#vignette)"/>`;
}

// A hand-dragged highlighter swipe: soft, slightly uneven ends rather than a perfect box.
function markerPath(x, y, w, h, seed) {
  const j = (n) => (hash(seed * 7 + n) - 0.5) * 6;
  const r = h * 0.4;
  return `M ${r2(x + r + j(1))} ${r2(y + j(2))} L ${r2(x + w - r + j(3))} ${r2(y + j(4))} Q ${r2(x + w + 6)} ${r2(y + h / 2)} ${r2(x + w - r + j(5))} ${r2(y + h + j(6))} L ${r2(x + r + j(7))} ${r2(y + h + j(8))} Q ${r2(x - 6)} ${r2(y + h / 2)} ${r2(x + r + j(1))} ${r2(y + j(2))} Z`;
}

function underline(x, y, w, color, seed, width = 2.2) {
  const j = (n) => (hash(seed * 11 + n) - 0.5) * 2.4;
  return `<path d="M ${r2(x)} ${r2(y + j(1))} Q ${r2(x + w / 2)} ${r2(y + 1.5 + j(2))} ${r2(x + w)} ${r2(y + j(3))}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round"/>`;
}

/* ------------------------------------------------------------- page build */

function buildPage({ blocks, header, dropped, lastBaselineY }) {
  const attempts = [
    ['xl', true], ['xl', false], ['large', true], ['large', false],
    ['normal', true], ['normal', false], ['compact', true], ['compact', false],
    ['tiny', false],
  ];

  for (const [mode, airy] of attempts) {
    const cfg = LAYOUTS[mode];
    const titleWords = textToWords(header, dropped);
    let titleSize = cfg.title;
    let titleLines = wrapWords(titleWords, 1000, titleSize);
    while (titleLines.length > 2 && titleSize > 32) {
      titleSize -= 4;
      titleLines = wrapWords(titleWords, 1000, titleSize);
    }
    // Header rows on the grid: 0 brand, 1 subject line, then the title line(s); body follows.
    const titleRule = GRID_TOP + 2 * cfg.pitch;
    const firstRule = titleRule + titleLines.length * cfg.pitch;
    const rows = layoutContent(blocks, cfg, airy, dropped, firstRule, lastBaselineY);
    if (rows) return { cfg, rows, titleLines, titleSize, titleRule, firstRule };
  }
  return null;
}

function starPath(cx, cy, r) {
  const pts = [];
  for (let i = 0; i < 10; i++) {
    const rad = i % 2 === 0 ? r : r * 0.42;
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    pts.push(`${r2(cx + rad * Math.cos(a))} ${r2(cy + rad * Math.sin(a))}`);
  }
  return `M ${pts.join(' L ')} Z`;
}

// Up to three banner lines, one per line break. ASCII only: the handwriting font cannot draw anything else.
function contactLines(value) {
  return String(value || '')
    .split(/\r?\n/)
    .map((line) => line.replace(/[^\x20-\x7E]/g, '').replace(/\s+/g, ' ').trim().slice(0, 90))
    .filter(Boolean)
    .slice(0, 3);
}

export function buildNotebookSvg({
  title,
  content,
  sections,
  subject,
  topic,
  template = 'classic',
  category,
  exam = 'JAMB',
  theme = 'blue', // blue (original) | auto (by subject) | green | orange | purple | red | teal
  contact = '', // e.g. "WhatsApp / Call: 0800 000 0000"; empty = no contact banner
  pageNumber = 1,
  totalPages = 1,
}) {
  const T = resolveTheme(theme, subject);
  const palette = { ...templatePalette(template) };
  if (T.accent) {
    palette.margin = T.accent;
    palette.secondary = T.tint;
  }
  const blocks = normalizeBlocks(sections, content);
  if (!blocks.length) throw new Error('Notebook content is empty; nothing to render.');

  const bannerLines = contactLines(contact);
  const geo = footerGeometry(bannerLines.length);
  const footerRuleY = geo.ruleY;
  const lastBaselineY = geo.lastBaseline;

  const dropped = new Set();
  const header = cleanText(title || topic || category || 'Learning Notes');
  const categoryTitle = cleanText(category || 'Lesson Notes').replace(/_/g, ' ');

  const page = buildPage({ blocks, header, dropped, lastBaselineY });
  if (!page) {
    throw new Error('Notebook content is too long to fit safely on one page. Shorten the generated content; no text was truncated.');
  }
  if (dropped.size) console.warn(`[notebook-studio] characters not available in the handwriting font were left out: ${[...dropped].join(' ')}`);

  const { cfg, rows, titleLines, titleSize, titleRule, firstRule } = page;
  const deco = [];
  const text = [];
  const markerList = T.markers && T.markers.length ? T.markers : [palette.marker];
  const markerFill = (path, color = markerList[0]) => `<path d="${path}" fill="${color}" opacity=".72" filter="url(#marker)"/>`;

  // ---- header: brand, subject line, highlighted title (all on ruled lines)
  const brandWords = textToWords('Shiney Brain Academy', new Set());
  const brandSize = 58;
  const brandW = lineWidth(brandWords, brandSize);
  const brandX = (WIDTH + 46 - brandW) / 2;
  const brandBase = GRID_TOP - cfg.lift;
  text.push(drawLine(brandWords, brandX, brandBase, brandSize, T.heading, HEAD_PLUGINS, 11));
  deco.push(underline(brandX - 10, brandBase + 11, brandW + 20, T.heading, 1, 2.6));
  deco.push(underline(brandX + 20, brandBase + 17, brandW - 30, T.heading, 2, 2));

  if (totalPages > 1) {
    const tagWords = textToWords(`Page ${pageNumber}/${totalPages}`, new Set());
    const tagSize = 34;
    const tagW = lineWidth(tagWords, tagSize);
    const tagX = CONTENT_RIGHT - tagW;
    deco.push(markerFill(markerPath(tagX - 14, brandBase - tagSize * 0.86, tagW + 28, tagSize * 1.2, 77), markerList[markerList.length > 1 ? 1 : 0]));
    text.push(drawLine(tagWords, tagX, brandBase, tagSize, T.heading, HEAD_PLUGINS, 13));
  }

  const metaWords = textToWords(`Subject: ${cleanText(subject || 'General')}  |  Exam: ${cleanText(exam)}  |  ${categoryTitle}`, dropped);
  const metaSize = cfg.body - 2;
  const metaW = lineWidth(metaWords, metaSize);
  text.push(drawLine(metaWords, Math.max(LEFT, (WIDTH + 46 - metaW) / 2), GRID_TOP + cfg.pitch - cfg.lift, metaSize, T.ink, BODY_PLUGINS, 12));

  titleLines.forEach((words, index) => {
    const baseline = titleRule + index * cfg.pitch - cfg.lift;
    const w = lineWidth(words, titleSize);
    deco.push(markerFill(markerPath(LEFT - 16, baseline - titleSize * 0.88, w + 36, titleSize * 1.22, 20 + index)));
    text.push(drawLine(words, LEFT, baseline, titleSize, T.heading, HEAD_PLUGINS, 30 + index));
  });

  // ---- body
  const blockRows = new Map();
  rows.forEach((item) => {
    if (!blockRows.has(item.blockStart)) blockRows.set(item.blockStart, []);
    blockRows.get(item.blockStart).push(item);
  });

  let headingCount = 0;
  rows.forEach((item, index) => {
    if (item.diagram) {
      drawDiagram(item, { deco, text, T, palette, markerList, top: firstRule + (item.row - 1) * cfg.pitch + 10, firstRule, cfg, index });
      return;
    }
    const baseline = firstRule + item.row * cfg.pitch - cfg.lift + (hash(index * 3 + 1) - 0.5) * 2;
    const { type, size, words } = item;
    const w = lineWidth(words, size);
    const blockLines = blockRows.get(item.blockStart);
    let x = item.x;
    let color = T.ink;
    let plugins = BODY_PLUGINS;

    if (type === 'heading') {
      color = T.heading;
      plugins = HEAD_PLUGINS;
      // each new PART heading takes the next highlighter colour of the theme
      const markerColor = markerList[headingCount % markerList.length];
      if (item.first) headingCount += 1;
      deco.push(markerFill(markerPath(x - 16, baseline - size * 0.88, w + 36, size * 1.22, 60 + index), markerColor));
    } else if (type === 'subheading') {
      color = T.heading;
      plugins = HEAD_PLUGINS;
      if (item.last) deco.push(underline(x - 2, baseline + 8, w + 4, T.heading, 90 + index));
    } else if (type === 'numbered') {
      // short labels such as "Definition:" are underlined, as teachers do on the board
      if (item.last && item.first && /:\s*$/.test(blockText(item))) deco.push(underline(x - 2, baseline + 8, w + 4, T.heading, 120 + index, 2));
    } else if (type === 'formula') {
      color = T.heading;
      if (item.first) {
        const top = baseline - size * 0.95;
        const height = blockLines.length * cfg.pitch - 6;
        deco.push(`<rect x="84" y="${r2(top)}" width="${CONTENT_RIGHT - 84 + 6}" height="${r2(height)}" rx="14" fill="${palette.secondary}" opacity=".9" stroke="${palette.margin}" stroke-width="2"/>`);
      }
      x = Math.max(100, (84 + CONTENT_RIGHT + 6 - w) / 2);
    } else if (type === 'example') {
      if (item.first) deco.push(`<rect x="84" y="${r2(baseline - size * 0.9)}" width="${CONTENT_RIGHT - 84 + 6}" height="${blockLines.length * cfg.pitch - 6}" rx="12" fill="${palette.secondary}" opacity=".95"/>`);
      x = 96;
    } else if (type === 'keypoint') {
      // KEY POINTS: tinted box, accent border and a hand-drawn star, like the boxed summaries in textbooks
      if (item.first) {
        const boxFill = T.tint || palette.secondary;
        deco.push(`<rect x="84" y="${r2(baseline - size * 0.9)}" width="${CONTENT_RIGHT - 84 + 6}" height="${blockLines.length * cfg.pitch - 6}" rx="12" fill="${boxFill}" stroke="${palette.margin}" stroke-width="2"/>`);
        deco.push(`<path d="${starPath(108, baseline - size * 0.3, 13)}" fill="${T.accent || T.heading}" stroke="${T.heading}" stroke-width="1.4" stroke-linejoin="round"/>`);
      }
    } else if (type === 'examfocus') {
      // EXAM FOCUS: warm red box so the exam traps stand out on the page
      color = T.note;
      if (item.first) {
        deco.push(`<rect x="84" y="${r2(baseline - size * 0.9)}" width="${CONTENT_RIGHT - 84 + 6}" height="${blockLines.length * cfg.pitch - 6}" rx="12" fill="#fdeceb" opacity=".95" stroke="${T.note}" stroke-width="2" stroke-dasharray="9 6"/>`);
        deco.push(`<circle cx="104" cy="${r2(baseline - size * 0.3)}" r="9" fill="none" stroke="${T.note}" stroke-width="3"/><circle cx="104" cy="${r2(baseline - size * 0.3)}" r="3.2" fill="${T.note}"/>`);
      }
    } else if (type === 'definition') {
      if (item.first) deco.push(`<rect x="76" y="${r2(baseline - size * 0.85)}" width="7" height="${blockLines.length * cfg.pitch - 10}" rx="3.5" fill="${palette.margin}"/>`);
    } else if (type === 'answer') {
      color = T.answer;
    } else if (type === 'note') {
      color = T.note;
      x = 96;
      if (item.first) deco.push(`<rect x="76" y="${r2(baseline - size * 0.85)}" width="5" height="${blockLines.length * cfg.pitch - 10}" rx="2.5" fill="${T.note}" opacity=".55"/>`);
    }

    if (item.first && type === 'bullet' && !item.isOption) {
      deco.push(`<circle cx="100" cy="${r2(baseline - size * 0.28)}" r="5.6" fill="${T.ink}"/>`);
    }
    if (item.label) {
      text.push(drawLine([[{ text: item.label, mode: 'n' }]], LEFT, baseline, size, T.heading, HEAD_PLUGINS, 200 + index));
    }

    text.push(drawLine(words, x, baseline, size, color, plugins, 300 + index));
  });

  // ---- footer: rule, brand line with dot separators, optional contact banner
  const footerSize = bannerLines.length ? 34 : 38;
  const footerParts = ['Shiney Brain Academy - Teaching', 'Learning', 'Excellence.'].map((part) => textToWords(part, dropped));
  const dotGap = 34;
  const partWidths = footerParts.map((words) => lineWidth(words, footerSize));
  const footerW = partWidths.reduce((a, b) => a + b, 0) + dotGap * (footerParts.length - 1);
  let fx = (WIDTH + 46 - footerW) / 2;
  const footerBase = geo.brandBase;
  const footer = [];
  footerParts.forEach((words, i) => {
    footer.push(drawLine(words, fx, footerBase, footerSize, T.heading, HEAD_PLUGINS, 900 + i));
    fx += partWidths[i];
    if (i < footerParts.length - 1) {
      footer.push(`<circle cx="${r2(fx + dotGap / 2)}" cy="${footerBase - footerSize * 0.3}" r="5" fill="${T.heading}"/>`);
      fx += dotGap;
    }
  });

  if (bannerLines.length) {
    // white handwriting on a coloured pill; each line shrinks to fit if it is long
    const drawn = bannerLines.map((line) => {
      const words = textToWords(line, new Set());
      let size = 31;
      while (lineWidth(words, size) > 990 && size > 20) size -= 2;
      return { words, size, w: lineWidth(words, size) };
    });
    const widest = Math.max(...drawn.map((d) => d.w));
    const pillW = Math.min(1090, widest + 90);
    const pillX = (WIDTH + 46 - pillW) / 2;
    footer.push(`<rect x="${r2(pillX)}" y="${geo.pillY}" width="${r2(pillW)}" height="${geo.pillH}" rx="${bannerLines.length > 1 ? 30 : 29}" fill="${T.heading}"/>`);
    drawn.forEach((d, i) => {
      footer.push(drawLine(d.words, pillX + (pillW - d.w) / 2, geo.pillY + 36 + i * 40, d.size, '#ffffff', HEAD_PLUGINS, 950 + i));
    });
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}">
    ${paperMarkup(palette, cfg.pitch)}
    ${deco.join('')}
    ${text.join('')}
    <path d="M 70 ${footerRuleY} Q 600 ${footerRuleY + 3} 1130 ${footerRuleY - 1}" fill="none" stroke="${T.heading}" stroke-width="2.6" stroke-linecap="round"/>
    ${footer.join('')}
  </svg>`;
}

function blockText(item) {
  return item.words.map((word) => word.map((run) => (run.arrow ? '' : run.text)).join('')).join(' ');
}

// When a page holds more than fits, drop the least valuable block instead of failing the whole note:
// a picture first, then a side note, a loose paragraph, and last the final plain bullet. Headings,
// definitions, formulas, questions, answers, options, key points, exam focus, tables and flows are
// never removed.
function trimOneBlock(sections) {
  const lastIndex = (test) => { for (let i = sections.length - 1; i >= 0; i--) if (test(sections[i])) return i; return -1; };
  const candidates = [
    lastIndex((b) => b.type === 'image'),
    lastIndex((b) => b.type === 'note'),
    lastIndex((b) => b.type === 'paragraph'),
    lastIndex((b) => b.type === 'bullet' && !OPTION_RE.test(String(b.text || '')) && b.text),
  ];
  const index = candidates.find((i) => i >= 0);
  if (index === undefined || sections.length <= 6) return null;
  return sections.filter((_, i) => i !== index);
}

export async function renderNotebookImage(options) {
  let current = options;
  let trimmed = 0;
  let svg;
  for (;;) {
    try {
      svg = buildNotebookSvg(current);
      break;
    } catch (error) {
      if (!options.autoTrim || !Array.isArray(current.sections) || !/too long/i.test(error.message)) throw error;
      const next = trimOneBlock(current.sections);
      if (!next) throw error;
      current = { ...current, sections: next };
      trimmed += 1;
    }
  }
  if (trimmed) console.warn(`[notebook-studio] page was too full: dropped ${trimmed} low-priority block(s) so it fits`);
  // The paper grain is incompressible noise (~1.3 MB as truecolour PNG); a 256-colour
  // palette keeps it visually identical at roughly a third of the size.
  return sharp(Buffer.from(svg)).png({ compressionLevel: 9, palette: true, quality: 90, effort: 6, colours: 256 }).toBuffer();
}

/**
 * Renders a multi-page note. `pages` is [{ title, sections }]; everything else is shared across pages.
 * Returns one PNG buffer per page, in order. Throws if any page cannot be drawn, so callers can
 * discard the whole note rather than publishing a half-finished set.
 */
export async function renderNotebookPages({ pages, ...shared }) {
  if (!Array.isArray(pages) || !pages.length) throw new Error('No pages to render.');
  const buffers = [];
  for (let i = 0; i < pages.length; i++) {
    try {
      buffers.push(await renderNotebookImage({
        ...shared,
        title: pages[i].title,
        sections: pages[i].sections,
        pageNumber: i + 1,
        totalPages: pages.length,
      }));
    } catch (error) {
      throw new Error(`Page ${i + 1}: ${error.message}`);
    }
  }
  return buffers;
}
