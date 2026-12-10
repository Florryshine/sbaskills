const DEFAULTS = Object.freeze({
  kurzgesagt: { lines: ['Could every planet fit', 'between Earth and the Moon?', 'At its farthest, yes.'], tag: 'They all fit' },
  'dan-koe': { lines: ['one choice.', 'then the next.'], depth: 9, seed: 5, light: false },
  breakdown: {
    title: 'Phone', subtitle: 'Exploded view',
    labels: [['Cover glass', 'toughened · 0.6 mm'], ['OLED display', '6.3 in · 120 Hz'], ['Titanium frame', 'grade 5 · 7.8 mm'], ['Logic board', '3 nm chip · 8 GB'], ['Battery', '3,582 mAh'], ['Back glass', 'matte · magnet ring']],
    time: '9:41', date: 'Saturday 1 November', accent: '#F08A5D',
  },
  graph: { label: '', values: null, labels: [], final: null, prefix: '', suffix: '', decimals: 0, dark: false },
  'map-route': { destination: null, minutes: null, distance: null, unit: 'km', places: [], accent: '#2f7cf6', seed: 7 },
  'low-poly': { lines: ['he waited every day', 'for almost 10 years'], sign: 'SHIBUYA', prev: 'EBISU', next: 'HARAJUKU', snow: true },
  minecraft: { lines: ['block by block', 'we build.'] },
  'minimalistic-graphics': { lines: ['every step feels small.', 'until you look back.'], steps: 5, light: false },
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
