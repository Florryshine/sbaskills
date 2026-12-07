/**
 * Phase 4: deterministic story-to-scene director.
 *
 * This is an offline, rule-based planning assistant, not an LLM. It turns
 * narration sentences into editable scene briefs, visual asset requirements,
 * camera suggestions and character cues. Unknown concepts are surfaced for
 * human asset selection instead of silently inventing an asset.
 */

const ENVIRONMENTS = [
  { id: 'classroom', terms: ['classroom', 'school', 'teacher', 'student', 'exam', 'examination', 'lesson', 'book', 'chalkboard'] },
  { id: 'farm', terms: ['farm', 'farmer', 'donkey', 'horse', 'cow', 'goat', 'sheep', 'barn', 'field', 'tractor'] },
  { id: 'village', terms: ['village', 'villager', 'hut', 'roof', 'well', 'market', 'compound'] },
  { id: 'home', terms: ['home', 'house', 'bedroom', 'kitchen', 'mother', 'father', 'family', 'door'] },
  { id: 'forest', terms: ['forest', 'jungle', 'tree', 'woods', 'lion', 'elephant', 'snake', 'bird'] },
  { id: 'road', terms: ['road', 'street', 'car', 'bus', 'journey', 'travel', 'bicycle', 'truck'] },
  { id: 'market', terms: ['market', 'shop', 'seller', 'customer', 'buy', 'sell', 'money'] },
];

const ASSET_TERMS = [
  ['farmer', ['farmer', 'farmers']],
  ['donkey', ['donkey', 'donkeys']],
  ['horse', ['horse', 'horses']],
  ['cow', ['cow', 'cows', 'cattle']],
  ['goat', ['goat', 'goats']],
  ['teacher', ['teacher', 'teachers']],
  ['student', ['student', 'students', 'pupil', 'pupils', 'child', 'children', 'boy', 'girl']],
  ['parent', ['mother', 'father', 'parent', 'parents']],
  ['book', ['book', 'books', 'textbook', 'textbooks']],
  ['house', ['house', 'houses', 'home', 'hut', 'huts']],
  ['roof', ['roof', 'rooftop']],
  ['tree', ['tree', 'trees']],
  ['car', ['car', 'cars', 'vehicle', 'vehicles']],
  ['bird', ['bird', 'birds']],
  ['lion', ['lion', 'lions']],
  ['dog', ['dog', 'dogs', 'puppy']],
  ['table', ['table', 'tables', 'desk', 'desks']],
  ['phone', ['phone', 'mobile', 'telephone']],
  ['bag', ['bag', 'bags', 'schoolbag']],
  ['money', ['money', 'coin', 'coins', 'cash']],
];

const ACTION_RULES = [
  { action: 'surprised', expression: 'surprised', terms: ['suddenly', 'shocked', 'surprised', 'astonished', 'could not believe', 'fell', 'crashed'] },
  { action: 'wave', expression: 'friendly', terms: ['waved', 'wave', 'greeted', 'said hello', 'goodbye'] },
  { action: 'point', expression: 'confident', terms: ['pointed', 'pointing', 'showed', 'look at', 'see', 'there'] },
  { action: 'nod', expression: 'friendly', terms: ['agreed', 'nodded', 'understood', 'accepted'] },
  { action: 'emphasize', expression: 'serious', terms: ['must', 'never', 'important', 'warning', 'remember', 'moral', 'lesson'] },
  { action: 'turn-left', expression: 'curious', terms: ['turned left', 'looked behind', 'searched'] },
  { action: 'turn-right', expression: 'curious', terms: ['turned right', 'looked around', 'noticed'] },
  { action: 'explain', expression: 'friendly', terms: ['explained', 'because', 'therefore', 'taught', 'said', 'asked', 'told'] },
];

const CAMERA_RULES = [
  { terms: ['fell', 'jumped', 'ran', 'chased', 'crashed', 'fighting', 'fought'], shot: 'action', movement: 'follow' },
  { terms: ['noticed', 'saw', 'looked', 'discovered', 'found'], shot: 'over-shoulder', movement: 'push-in' },
  { terms: ['once', 'long ago', 'one day', 'in a village', 'in a forest'], shot: 'establishing-wide', movement: 'slow-dolly-in' },
  { terms: ['said', 'explained', 'asked', 'told', 'moral', 'lesson'], shot: 'medium', movement: 'gentle-orbit' },
];

const escapeRegExp = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const containsTerm = (text, term) => new RegExp('(^|[^a-z])' + escapeRegExp(term.toLowerCase()) + '([^a-z]|$)', 'i').test(text);

function sentenceList(script) {
  return String(script || '')
    .replace(/\r/g, '')
    .split(/(?<=[.!?])\s+|\n+/)
    .map((part) => part.trim())
    .filter(Boolean);
}

function chooseEnvironment(text) {
  let best = { id: 'unknown', score: 0 };
  for (const item of ENVIRONMENTS) {
    const score = item.terms.reduce((sum, term) => sum + (containsTerm(text, term) ? 1 : 0), 0);
    if (score > best.score) best = { id: item.id, score };
  }
  return best.id;
}

function collectAssets(text) {
  const found = [];
  for (const [asset, terms] of ASSET_TERMS) {
    if (terms.some((term) => containsTerm(text, term))) found.push(asset);
  }
  return found;
}

function chooseAction(text, index) {
  for (const rule of ACTION_RULES) {
    if (rule.terms.some((term) => text.toLowerCase().includes(term))) {
      return { action: rule.action, expression: rule.expression };
    }
  }
  return index === 0
    ? { action: 'idle', expression: 'curious' }
    : { action: 'explain', expression: 'friendly' };
}

function chooseCamera(text, index) {
  for (const rule of CAMERA_RULES) {
    if (rule.terms.some((term) => text.toLowerCase().includes(term))) {
      return { shot: rule.shot, movement: rule.movement };
    }
  }
  return { shot: index === 0 ? 'establishing-wide' : 'medium', movement: 'slow-pan' };
}

/**
 * @param {string} script narration/script text
 * @param {{durationSeconds?: number, wordsPerMinute?: number}} options
 */
export function planStoryScenes(script, options = {}) {
  const sentences = sentenceList(script);
  if (!sentences.length) {
    return { version: 1, source: 'rule-based', durationSeconds: 0, scenes: [], characterCues: [], reviewNotes: ['Enter a narration script to create a storyboard.'] };
  }

  const wordsPerMinute = Math.max(80, Math.min(220, Number(options.wordsPerMinute) || 145));
  const wordCounts = sentences.map((sentence) => (sentence.match(/[\p{L}\p{N}’'-]+/gu) || []).length || 1);
  const totalWords = wordCounts.reduce((sum, count) => sum + count, 0);
  const estimatedDuration = totalWords / wordsPerMinute * 60;
  const requestedDuration = Number(options.durationSeconds);
  const durationSeconds = Number.isFinite(requestedDuration) && requestedDuration > 0
    ? requestedDuration
    : Math.max(3, estimatedDuration);

  let cursor = 0;
  const scenes = sentences.map((narration, index) => {
    const sceneDuration = index === sentences.length - 1
      ? Math.max(1, durationSeconds - cursor)
      : durationSeconds * wordCounts[index] / totalWords;
    const start = cursor;
    const end = index === sentences.length - 1 ? durationSeconds : cursor + sceneDuration;
    cursor = end;

    const environment = chooseEnvironment(narration);
    const assets = collectAssets(narration);
    const direction = chooseAction(narration, index);
    const camera = chooseCamera(narration, index);
    const unknownSetting = environment === 'unknown';
    return {
      id: `scene-${index + 1}`,
      start: Number(start.toFixed(2)),
      end: Number(end.toFixed(2)),
      narration,
      environment,
      characters: assets.filter((asset) => !['book', 'house', 'roof', 'tree', 'table', 'phone', 'bag', 'money'].includes(asset)),
      props: assets.filter((asset) => ['book', 'house', 'roof', 'tree', 'table', 'phone', 'bag', 'money'].includes(asset)),
      characterDirection: direction,
      camera,
      visualBrief: unknownSetting
        ? 'Choose an environment and visual assets for this narration.'
        : `Show ${assets.length ? assets.join(', ') : 'the relevant story subjects'} in a ${environment} setting.`,
      needsReview: unknownSetting || assets.length === 0,
      assetSearchTerms: [...new Set([...assets, ...(unknownSetting ? [] : [environment])])],
    };
  });

  const characterCues = scenes.map((scene) => ({
    id: scene.id,
    start: scene.start,
    end: scene.end,
    action: scene.characterDirection.action,
    expression: scene.characterDirection.expression,
    intensity: 0.75,
    transition: 0.3,
  }));

  const reviewNotes = [];
  if (!Number.isFinite(requestedDuration) || requestedDuration <= 0) {
    reviewNotes.push(`Timing is estimated at ${wordsPerMinute} words per minute. Set the actual narration duration and regenerate for closer alignment.`);
  }
  if (scenes.some((scene) => scene.needsReview)) {
    reviewNotes.push('Some scenes have missing or uncertain visual assets. Select the correct 3D models and environments before rendering.');
  }
  reviewNotes.push('This planner uses transparent keyword rules, not AI. Review the storyboard: words can have different meanings depending on context.');
  return {
    version: 1,
    source: 'rule-based',
    durationSeconds: Number(durationSeconds.toFixed(2)),
    scenes,
    characterCues,
    reviewNotes,
  };
}

export { sentenceList, chooseEnvironment, collectAssets, chooseAction, chooseCamera };
