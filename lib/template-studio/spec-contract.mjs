const DEFAULTS = Object.freeze({
  kurzgesagt: { lines: ['Could every planet fit', 'between Earth and the Moon?', 'At its farthest, yes.'], tag: 'They all fit' },
  'dan-koe': { lines: ['one choice.', 'then the next.'], depth: 9, seed: 5, light: false },
  breakdown: {
    title: 'Phone', subtitle: 'Exploded view',
    labels: [],
    time: '9:41', date: 'Saturday 1 November', accent: '#F08A5D',
  },
  graph: { label: '', values: null, labels: [], final: null, prefix: '', suffix: '', decimals: 0, dark: false },
  'map-route': { destination: null, minutes: null, distance: null, unit: 'km', places: [], accent: '#2f7cf6', seed: 7 },
  'low-poly': { lines: ['he waited every day', 'for almost 10 years'], sign: 'SHIBUYA', prev: 'EBISU', next: 'HARAJUKU', snow: true },
  minecraft: { lines: ['block by block', 'we build.'] },
  'minimalistic-graphics': { lines: ['every step feels small.', 'until you look back.'], steps: 5, light: false },
  anthropic: { title: 'Keep going', worlds: ['savanna', 'steppe', 'sea', 'dune', 'ice', 'orbit', 'moon', 'mars'], grain: 1 },
  ps2: { title: 'MISSION PASSED', sub: 'home before bingo', prompt: 'Press ✕ to drift', plate: 'NANA', car: '#d8c49a', cardigan: '#e0568c', stars: 5 },
  roblox: { lines: ['the floor', 'is', 'LAVA'], oof: 'oof', board: ['NO', 'RUNNING'], hoodie: '#2f6bff', beanie: '#ffc928' },
  sims: { lines: ['New skill: Cooking', 'level 0'], needs: ['Hunger', 'Fun', 'Comfort', 'Energy'], wallpaper: 'teal', shirt: '#6a5136' },
  vox: { title: ['Why planes', 'avoid Tibet'], highlight: 'Tibet', label: 'avg 14,800 ft', region: 'TIBET', from: 'EUROPE', to: 'EAST ASIA', accent: '#ffd800', line: '#e0261c' },
});

export const UPSTREAM_TEMPLATE_SPEC_DEFAULTS = DEFAULTS;

function fail(message) { throw new TypeError(message); }
function string(value, field, max, { optional = false } = {}) {
  if (optional && (value === null || value === undefined || value === '')) return;
  if (typeof value !== 'string' || value.length > max) fail(`"${field}" must be text no longer than ${max} characters.`);
}
function hex(value, field = 'accent') {
  if (typeof value !== 'string' || !/^#[0-9a-f]{6}$/i.test(value)) fail(`"${field}" must be a six-digit hex colour.`);
}
function lines(value, maxLines, maxChars) {
  if (!Array.isArray(value) || value.length < 1 || value.length > maxLines) fail(`"lines" must contain 1 to ${maxLines} captions.`);
  value.forEach((line, i) => string(line, `lines[${i}]`, maxChars));
}
function sum(text, glyphs) {
  return glyphs.reduce((count, glyph) => count + (String(text).split(glyph).length - 1), 0);
}
function integer(value, field, min, max) {
  if (!Number.isInteger(value) || value < min || value > max) fail(`"${field}" must be a whole number from ${min} to ${max}.`);
}
function validate(templateId, spec) {
  switch (templateId) {
    case 'kurzgesagt':
      lines(spec.lines, 3, 32); string(spec.tag, 'tag', 18); break;
    case 'dan-koe':
      lines(spec.lines, 2, 34); integer(spec.depth, 'depth', 6, 10); integer(spec.seed, 'seed', 0, 1000000);
      if (typeof spec.light !== 'boolean') fail('"light" must be true or false.'); break;
    case 'breakdown':
      string(spec.title, 'title', 32); string(spec.subtitle, 'subtitle', 42);
      if (!Array.isArray(spec.labels) || spec.labels.length !== 6 || !spec.labels.every(x => Array.isArray(x) && x.length >= 1 && x.length <= 2)) fail('"labels" needs six [name, note] layer entries.');
      spec.labels.forEach((entry, i) => { string(entry[0], `labels[${i}][0]`, 16); if (entry[1] !== undefined) string(entry[1], `labels[${i}][1]`, 22); });
      string(spec.time, 'time', 20); string(spec.date, 'date', 28); hex(spec.accent); break;
    case 'graph':
      string(spec.label, 'label', 48);
      if (!Array.isArray(spec.values) || spec.values.length < 2 || !spec.values.every(v => typeof v === 'number' && Number.isFinite(v) && v >= 0) || !spec.values.some(v => v > 0)) fail('"values" needs two or more non-negative numbers, with at least one above zero; SBA will not invent data.');
      if (!Array.isArray(spec.labels) || (spec.labels.length && spec.labels.length !== spec.values.length)) fail('"labels" must be empty or match the number of values.');
      spec.labels.forEach((v, i) => string(v, `labels[${i}]`, 18));
      if (spec.final !== null && spec.final !== undefined && (typeof spec.final !== 'number' || !Number.isFinite(spec.final))) fail('"final" must be a finite number or null.');
      string(spec.prefix, 'prefix', 8); string(spec.suffix, 'suffix', 12); integer(spec.decimals, 'decimals', 0, 3);
      if (typeof spec.dark !== 'boolean') fail('"dark" must be true or false.'); break;
    case 'map-route':
      string(spec.destination, 'destination', 26);
      if (!spec.destination || !Number.isFinite(spec.minutes) || !Number.isFinite(spec.distance) || spec.minutes <= 0 || spec.distance <= 0) fail('"destination", positive "minutes" and positive "distance" are required route facts.');
      string(spec.unit, 'unit', 8); if (!Array.isArray(spec.places) || spec.places.length > 5) fail('"places" must contain at most five supplied waypoints.');
      spec.places.forEach((v, i) => string(v, `places[${i}]`, 24)); hex(spec.accent); integer(spec.seed, 'seed', 0, 1000000); break;
    case 'low-poly':
      lines(spec.lines, 2, 28);
      for (const [key, max] of [['sign',20],['prev',9],['next',9]]) {
        string(spec[key], key, max);
        if (!/^[A-Za-z0-9 .-]*$/.test(spec[key])) fail(`"${key}" contains unsupported sign characters.`);
      }
      if (typeof spec.snow !== 'boolean') fail('"snow" must be true or false.'); break;
    case 'minecraft':
      lines(spec.lines, 2, 17);
      if (spec.lines[1] && spec.lines[1].length > 9) fail('minecraft second line must be 9 characters or fewer.'); break;
    case 'minimalistic-graphics':
      lines(spec.lines, 2, 34); integer(spec.steps, 'steps', 3, 7);
      if (typeof spec.light !== 'boolean') fail('"light" must be true or false.'); break;
    case 'anthropic': {
      string(spec.title, 'title', 16);
      const worlds = spec.worlds;
      const builtIn = ['savanna', 'steppe', 'sea', 'dune', 'ice', 'orbit', 'moon', 'mars'];
      if (!Array.isArray(worlds) || worlds.length < 2 || worlds.length > 10) fail('"worlds" takes 2 to 10 world names; the last one stays and holds the title.');
      worlds.forEach((world, i) => {
        if (!builtIn.includes(world)) fail(`"worlds[${i}]" must be one of: ${builtIn.join(', ')}.`);
      });
      integer(spec.grain, 'grain', 0, 3);
      break;
    }
    case 'ps2': {
      string(spec.title, 'title', 16); if (!spec.title) fail('"title" is 1 to 16 characters (it is the big gold line).');
      string(spec.sub, 'sub', 26); string(spec.prompt, 'prompt', 22);
      if (sum(spec.prompt, ['✕', '○', '□', '△']) > 1) fail('"prompt" may contain at most one button glyph (✕ ○ □ △).');
      string(spec.plate, 'plate', 7); hex(spec.car, 'car'); hex(spec.cardigan, 'cardigan');
      integer(spec.stars, 'stars', 1, 5);
      break;
    }
    case 'roblox': {
      lines(spec.lines, 3, 14);
      if (spec.lines[spec.lines.length - 1].length > 8) fail('the last "lines" caption is the big one; keep it within 8 characters.');
      string(spec.oof, 'oof', 12);
      if (!Array.isArray(spec.board) || spec.board.length < 1 || spec.board.length > 2 || !spec.board.every(x => typeof x === 'string' && x.length <= 9 && /^[A-Za-z0-9!?+=-]+$/.test(x))) fail('"board" takes up to 2 lines of up to 9 characters (letters, digits and ! ? + - = only).');
      hex(spec.hoodie, 'hoodie'); hex(spec.beanie, 'beanie');
      break;
    }
    case 'sims': {
      lines(spec.lines, 2, 24);
      if (spec.lines[0].length > 19) fail('"lines[0]" fits up to 19 characters in the message box.');
      if (spec.lines[1] && spec.lines[1].length > 24) fail('"lines[1]" fits up to 24 characters in the message box.');
      if (!Array.isArray(spec.needs) || spec.needs.length !== 4) fail('"needs" takes exactly 4 words for the bars.');
      spec.needs.forEach((word, i) => string(word, `needs[${i}]`, 8));
      if (!['teal', 'mustard', 'rose', 'sky'].includes(spec.wallpaper)) fail('"wallpaper" is one of: teal, mustard, rose, sky.');
      hex(spec.shirt, 'shirt');
      break;
    }
    case 'vox': {
      lines(spec.title, 2, 16);
      if (spec.highlight && !spec.title.some(line => line.includes(spec.highlight))) fail('"highlight" has to be a piece of the title, exactly as written.');
      string(spec.highlight, 'highlight', 16); string(spec.label, 'label', 18); string(spec.region, 'region', 10);
      string(spec.from, 'from', 12); string(spec.to, 'to', 12);
      hex(spec.accent, 'accent'); hex(spec.line, 'line');
      break;
    }
    default: fail(`Unknown upstream template: ${templateId}`);
  }
}

export function validateUpstreamTemplateSpec(templateId, input = {}) {
  const defaults = DEFAULTS[templateId];
  if (!defaults) fail(`Unknown upstream template: ${templateId}`);
  if (!input || typeof input !== 'object' || Array.isArray(input)) fail('Template spec must be a JSON object.');
  const unknown = Object.keys(input).filter(key => !Object.hasOwn(defaults, key));
  if (unknown.length) fail(`Unsupported field(s): ${unknown.join(', ')}`);
  const spec = { ...defaults, ...input };
  validate(templateId, spec);
  return spec;
}
