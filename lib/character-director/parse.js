// lib/character-director/parse.js
// Script-to-animation parser: turns a plain-text directing script into an
// executable project JSON. Tolerant and keyword-based on purpose: lines the
// parser does not understand are kept in `unparsed` notes instead of being
// silently dropped, so a human can review what was missed.

const { normalizeProject, validateProject } = require('./schema');
const { NAMED_TARGETS } = require('./camera');

// Words that mark a camera instruction and the shot they map to.
const SHOT_PHRASES = [
  [/extreme close[- ]?up/i, 'extremeCloseUp'],
  [/close[- ]?up/i, 'closeUp'],
  [/over[- ]the[- ]shoulder/i, 'overShoulder'],
  [/wide[ -]?(camera[ -])?(shot|angle|view)|establish(ing)?/i, 'wide'],
  [/high[- ]angle|from above|bird/i, 'highAngle'],
  [/low[- ]angle|from below|worm/i, 'lowAngle'],
  [/two[- ]shot|both (characters|of them)/i, 'twoShot'],
  [/medium shot|mid shot|waist/i, 'medium'],
  [/side (angle|view|shot)|profile/i, 'medium'],
  [/front angle|front view/i, 'medium'],
];

const TARGET_WORDS = {
  chalkboard: 'board', board: 'board', blackboard: 'board',
  desk: 'desk', table: 'desk',
  door: 'door', window: 'window',
  experiment: 'experiment', equipment: 'experiment',
  teacher: null, student: null, // resolved per cast below
};

const TARGET_X = { board: 0, desk: 0, door: -5.2, window: 5.2, experiment: 1.8 };

function detectShot(line) {
  for (const [re, shot] of SHOT_PHRASES) if (re.test(line)) return shot;
  return null;
}

function detectTarget(line, castNames) {
  const lower = line.toLowerCase();
  for (const word of Object.keys(TARGET_WORDS)) {
    if (TARGET_WORDS[word] && lower.includes(word)) return TARGET_WORDS[word];
  }
  for (const name of castNames) {
    if (name && lower.includes(name.toLowerCase())) return { charId: name };
  }
  return null;
}

function detectActions(line, castNames) {
  const lower = line.toLowerCase();
  const found = [];
  const who = castNames.find((n) => n && lower.includes(n.toLowerCase())) || castNames[0];
  const add = (doName, extra) => found.push({ charId: who, do: doName, ...extra });
  if (/\braises? (the |her |his |their )?(right )?hand|waves?|waving|greets/i.test(line)) add('wave', {});
  if (/points? (at|towards|to)|pointing/i.test(line)) add('point', { target: (detectTarget(line, castNames) || {}).target || (detectTarget(line, castNames) || {}).charId || 'board' });
  if (/presents?|shows?|gestures? (towards|at)|holds? out/i.test(line)) add('present', { target: (detectTarget(line, castNames) || {}).target || (detectTarget(line, castNames) || {}).charId || 'board' });
  if (/nods?|nodding|agrees/i.test(line)) add('nod', {});
  if (/shakes? (the |her |his |their )?head|disagrees|says no/i.test(line)) add('shake', {});
  if (/talks?|speaks?|explains?|narrat/i.test(line)) add('talk', {});
  if (/surprised|shocked|gasp/i.test(line)) add('reactSurprise', {});
  if (/confused|puzzled|wonders/i.test(line)) add('reactConfused', {});
  if (/cheers?|celebrat/i.test(line)) add('cheer', {});
  if (/laughs?|smiles? (broadly)|giggles/i.test(line)) add('laugh', {});
  if (/stands? (beside|near|next to|at the|at\b)|is standing/i.test(line)) add('idle', {});
  if (/sits? (down)|seated/i.test(line)) add('sit', {});
  if (/stands? up|rises/i.test(line)) add('stand', {});
  if (/turns? (around|to)|faces? (the |him |her |them )/i.test(line)) add('turn', { facing: -1 });
  if (/walks?|steps?|moves? (to|towards)|enters? the scene|runs?/i.test(line)) {
    const run = /runs?|rushes|hurries/i.test(line);
    const fromMatch = line.match(/from ([\w-]+)/i);
    const toMatch = line.match(/(?:to|towards) (?:the )?([\w-]+)/i);
    const resolveX = (word) => {
      if (!word) return null;
      const w = word.toLowerCase();
      for (const k of Object.keys(TARGET_X)) if (w.includes(k)) return TARGET_X[k];
      const n = Number(word);
      return Number.isFinite(n) ? n / 100 : null;
    };
    add(run ? 'run' : 'walk', {
      from: resolveX(fromMatch && fromMatch[1]),
      to: resolveX(toMatch && toMatch[1]),
    });
  }
  return found;
}

const TIME_RE = /^(\d+(?:\.\d+)?)\s*[-\u2013to]+\s*(\d+(?:\.\d+)?)\s*(?:seconds?|secs?|s)?\s*:?(.*)$/i;

// Parse the directing-script text format:
//
//   SCENE 1:
//   Duration: 10 seconds.
//   Environment: Classroom.
//   Character: Teacher 1.
//
//   0-3 seconds:
//   Wide camera shot.
//   Teacher stands beside the chalkboard.
//
// Returns { project, unparsed } where unparsed lists lines nothing matched.
function parseScript(text, options = {}) {
  const unparsed = [];
  const lines = String(text || '').split(/\r?\n/).map((l) => l.trim());
  const scenes = [];
  let scene = null;
  let range = null; // { t0, t1 }

  const ensureScene = () => {
    if (!scene) {
      scene = { id: `scene-${scenes.length + 1}`, duration: 10, environment: { type: options.environment || 'classroom' }, cast: [], actions: [], camera: [], dialogue: [] };
    }
    return scene;
  };

  const castNames = [];
  const nameFor = (raw) => {
    const clean = String(raw || '').replace(/[^\w\s-]/g, '').trim();
    const key = clean.toLowerCase().replace(/\s+/g, '-');
    if (!castNames.includes(key)) castNames.push(key);
    return key;
  };

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (!line || /^---+$/.test(line)) continue;

    const sceneMatch = line.match(/^scene\s*(\d+)\s*:?$/i) || line.match(/^\[(?:scene\s*)?(\d+)\]$/i);
    if (sceneMatch) {
      if (scene) scenes.push(scene);
      scene = { id: `scene-${sceneMatch[1]}`, duration: 10, environment: { type: options.environment || 'classroom' }, cast: [], actions: [], camera: [], dialogue: [] };
      range = null;
      continue;
    }

    const s = ensureScene();
    const durMatch = line.match(/^duration\s*:\s*(\d+(?:\.\d+)?)\s*(seconds?|secs?|s)?/i);
    if (durMatch) { s.duration = Number(durMatch[1]) || 10; continue; }

    const envMatch = line.match(/^environment\s*:\s*([\w-]+)/i);
    if (envMatch) {
      const env = envMatch[1].toLowerCase();
      s.environment = { type: ['classroom', 'laboratory', 'studio', 'street', 'abstract'].includes(env) ? env : 'classroom', seed: 1 };
      continue;
    }

    const charMatch = line.match(/^characters?\s*:\s*(.+)$/i);
    if (charMatch) {
      for (const part of charMatch[1].split(/,| and /i)) {
        const nm = nameFor(part);
        if (nm && !s.cast.some((c) => c.charId === nm)) s.cast.push({ charId: nm, x: -1 + s.cast.length * 2, z: 0, facing: 1 });
      }
      continue;
    }

    const timeMatch = line.match(TIME_RE);
    if (timeMatch && !/^\d+(\.\d+)?\s*(fps|frames)/i.test(line)) {
      range = { t0: Number(timeMatch[1]), t1: Number(timeMatch[2]) };
      continue;
    }

    // Dialogue: "Teacher: "...""
    const quote = line.match(/^([\w\s-]+?)\s*:\s*["“](.+)["”]\s*$/);
    if (quote) {
      s.dialogue.push({ who: nameFor(quote[1]), text: quote[2], t0: range ? range.t0 : 0 });
      continue;
    }

    if (!line || !/[a-z]/i.test(line)) continue;

    const shot = detectShot(line);
    const target = detectTarget(line, castNames);
    const acts = detectActions(line, castNames);

    // "Camera moves closer." / "Camera zooms in." -> push toward the subject.
    if (/^camera\s+(moves?\s+(closer|in)|zooms?\s+in|pushes?\s+in)/i.test(line)) {
      s.camera.push({ do: 'shot', shot: 'medium', at: range ? range.t0 : 0, dur: range ? Math.max(0.5, range.t1 - range.t0) : 2, target: castNames[0], ease: 'easeInOut' });
      continue;
    }
    // "Camera focuses on the experiment." -> close-up of a named target.
    if (/^camera\s+(focuses?\s+on|focus\s+on|moves?\s+to|shows)/i.test(line)) {
      const tgt = detectTarget(line, castNames);
      s.camera.push({ do: 'shot', shot: 'closeUp', at: range ? range.t0 : 0, dur: range ? Math.max(0.5, range.t1 - range.t0) : 2, target: tgt ? (tgt.charId || tgt) : 'centre', ease: 'easeInOut' });
      continue;
    }

    if (shot) {
      s.camera.push({ do: 'shot', shot, at: range ? range.t0 : 0, dur: range ? Math.max(0.5, range.t1 - range.t0) : Math.max(2, s.duration * 0.4), target: target ? (target.charId || target) : undefined, ease: 'easeInOut' });
      if (acts.length) {
        for (const a of acts) s.actions.push({ ...a, at: range ? range.t0 : 0, dur: Math.max(0.8, (range ? range.t1 - range.t0 : 2) * 0.8) });
      }
      continue;
    }
    if (acts.length) {
      for (const a of acts) {
        const dur = range ? Math.max(0.8, range.t1 - range.t0) : 2;
        s.actions.push({ ...a, at: range ? range.t0 : 0, dur });
        // "stands beside the chalkboard" style placement
        if (/stands? beside|stands? near|stands? at|stands? next to/i.test(line) && a.do === 'idle') {
          // handled below by placement words
        }
      }
      const placeMatch = line.match(/beside the ([\w-]+)|next to the ([\w-]+)|near the ([\w-]+)/i);
      const placeWord = placeMatch && (placeMatch[1] || placeMatch[2] || placeMatch[3]);
      if (placeWord) {
        // Normalise synonyms through TARGET_WORDS (chalkboard -> board, ...).
        const placeKey = TARGET_WORDS[placeWord.toLowerCase()] || placeWord.toLowerCase();
        if (TARGET_X[placeKey] !== undefined) {
          const who = acts[0].charId;
          const member = s.cast.find((c) => c.charId === who);
          if (member) member.x = TARGET_X[placeKey] + 1.2;
        }
      }
      continue;
    }
    // A bare named-target line like "Chalkboard." while a time range is open:
    // treat it as a camera focus on that target.
    if (target && line.split(/\s+/).length <= 3) {
      s.camera.push({ do: 'shot', shot: 'medium', at: range ? range.t0 : 0, dur: range ? Math.max(0.5, range.t1 - range.t0) : 2, target: target.charId || target, ease: 'easeInOut' });
      continue;
    }
    unparsed.push({ line: i + 1, text: line });
  }
  if (scene) scenes.push(scene);

  // Guarantee every scene has at least a wide camera track and one cast member.
  scenes.forEach((s, i) => {
    if (!s.cast.length) s.cast.push({ charId: castNames[0] || 'teacher1', x: 0, z: 0, facing: 1 });
    if (!s.camera.length) s.camera.push({ do: 'shot', shot: 'wide', at: 0, dur: s.duration, ease: 'easeInOut' });
    s.id = s.id || `scene-${i + 1}`;
  });

  // Characters referenced but never declared get the default look.
  const characters = castNames.map((id, i) => ({
    id,
    name: id.replace(/[-_]/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
    shirt: ['#f4f6f8', '#e2725b', '#31436b', '#5c9561'][i % 4],
    trousers: ['#263a57', '#31436b', '#263a57', '#171c24'][i % 4],
  }));

  const project = normalizeProject({ title: options.title || 'Parsed script', scenes, characters });
  const { errors } = validateProject(project);
  return { project, unparsed, validationErrors: errors };
}

module.exports = { parseScript, detectShot, detectTarget, detectActions };
