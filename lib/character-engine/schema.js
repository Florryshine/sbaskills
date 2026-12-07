// lib/character-engine/schema.js
// Camera-Directed Character Animation Engine — project schema, defaults, validation.
//
// Architectural principle:
//   CHARACTER + ENVIRONMENT + ACTIONS + CAMERA DIRECTION + TIMELINE = ANIMATION
//
// A Project is pure data (JSON-serialisable) so the same file drives the
// in-browser preview, the visual editor and the Remotion render with zero
// translation layers.

const ORIENTATIONS = {
  '16:9': { w: 16, h: 9 },
  '9:16': { w: 9, h: 16 },
  '1:1': { w: 1, h: 1 },
};

const RESOLUTIONS = {
  '720p': { long: 1280 },
  '1080p': { long: 1920 },
};

// Resolve final pixel dimensions for a project.
function outputSize(orientation, resolution) {
  const o = ORIENTATIONS[orientation] ? orientation : '16:9';
  const r = RESOLUTIONS[resolution] ? RESOLUTIONS[resolution] : RESOLUTIONS['1080p'];
  const { w, h } = ORIENTATIONS[o];
  if (w >= h) return { width: r.long, height: Math.round((r.long * h) / w) };
  return { width: Math.round((r.long * w) / h), height: r.long };
}

const ENVIRONMENTS = ['classroom', 'laboratory', 'studio', 'street', 'abstract'];

const SHOTS = [
  'wide', 'medium', 'closeUp', 'extremeCloseUp', 'overShoulder',
  'highAngle', 'lowAngle', 'twoShot', 'custom',
];

const ACTIONS = [
  'idle', 'walk', 'run', 'wave', 'point', 'present', 'nod', 'shake',
  'talk', 'reactSurprise', 'reactConfused', 'cheer', 'laugh',
  'sit', 'stand', 'turn', 'lookAt', 'expression',
];

const EXPRESSIONS = ['neutral', 'happy', 'sad', 'surprised', 'confused', 'angry', 'thoughtful'];

const EASINGS = ['linear', 'easeIn', 'easeOut', 'easeInOut', 'expoOut'];

const DEFAULT_CHARACTER = {
  id: 'teacher1',
  name: 'Teacher',
  skin: '#8c563d',
  hair: '#171c24',
  shirt: '#f4f6f8',
  trousers: '#263a57',
  accent: '#f3c84b',
  proportions: { headR: 0.34, torsoH: 1.1, legH: 1.0, armL: 0.85 },
};

const DEFAULT_SCENE = {
  id: 'scene-1',
  duration: 10,
  environment: { type: 'classroom', seed: 1 },
  cast: [{ charId: 'teacher1', x: -1.5, z: 0, facing: 1 }],
  actions: [],
  camera: [{ do: 'shot', shot: 'wide', at: 0, dur: 10, ease: 'easeInOut' }],
  overlays: [],
  dialogue: [],
  props: [],
  transition: { type: 'fade', dur: 0.5 },
};

function normalizeCharacter(c) {
  return {
    ...DEFAULT_CHARACTER,
    ...c,
    proportions: { ...DEFAULT_CHARACTER.proportions, ...(c.proportions || {}) },
  };
}

function normalizeScene(s, i) {
  const scene = { ...DEFAULT_SCENE, ...s, id: s.id || `scene-${i + 1}` };
  scene.duration = Math.max(1, Number(scene.duration) || DEFAULT_SCENE.duration);
  scene.environment = { type: 'classroom', seed: 1, ...(s.environment || {}) };
  scene.cast = (scene.cast || []).map((c) => ({ charId: 'teacher1', x: 0, z: 0, facing: 1, ...c }));
  scene.actions = (scene.actions || []).map((a, j) => ({
    id: `a${i}-${j}`, charId: scene.cast[0]?.charId || 'teacher1',
    at: 0, dur: 1.5, ease: 'easeInOut', ...a,
  }));
  scene.camera = (scene.camera && scene.camera.length ? scene.camera : [{ ...DEFAULT_SCENE.camera[0] }])
    .map((c, j) => ({ do: 'shot', shot: 'wide', at: 0, dur: scene.duration, ease: 'easeInOut', ...c, id: `c${i}-${j}` }));
  scene.overlays = scene.overlays || [];
  scene.dialogue = scene.dialogue || [];
  scene.props = (scene.props || []).map((p, j) => ({ id: p.id || `sp${i}-${j}`, propId: p.propId, x: 0, y: 0, z: 0, rotationY: 0, scale: 1, ...p }));
  scene.transition = { type: 'fade', dur: 0.5, ...(s.transition || {}) };
  return scene;
}

function normalizeProject(raw) {
  const p = raw && typeof raw === 'object' ? raw : {};
  const orientation = ORIENTATIONS[p.orientation] ? p.orientation : '16:9';
  const resolution = RESOLUTIONS[p.resolution] ? p.resolution : '1080p';
  const size = outputSize(orientation, resolution);
  const fps = Number(p.fps) || 30;
  return {
    title: String(p.title || 'Untitled animation'),
    brandLine: p.brandLine !== undefined ? String(p.brandLine) : 'Shiney Brain Academy',
    fps,
    orientation,
    resolution,
    width: size.width,
    height: size.height,
    seed: Number(p.seed) || 7,
    characters: (p.characters && p.characters.length ? p.characters : [DEFAULT_CHARACTER]).map(normalizeCharacter),
    props: (p.props || []).map((prop) => ({ id: String(prop.id || ''), name: String(prop.name || 'Prop'), assetId: prop.assetId || null, assetKind: 'prop', ...prop })),
    scenes: (p.scenes && p.scenes.length ? p.scenes : [{ ...DEFAULT_SCENE }]).map(normalizeScene),
    narration: p.narration || null,
  };
}

function projectDuration(project) {
  return (project.scenes || []).reduce((sum, s) => sum + (Number(s.duration) || 0), 0);
}

function sceneStart(project, sceneId) {
  let t = 0;
  for (const s of project.scenes || []) {
    if (s.id === sceneId) return t;
    t += Number(s.duration) || 0;
  }
  return t;
}

// Validate returns { ok, errors } — errors are human-readable strings.
function validateProject(raw) {
  const errors = [];
  if (!raw || typeof raw !== 'object') return { ok: false, errors: ['Project must be a JSON object.'] };
  const p = normalizeProject(raw);
  if (!p.scenes.length) errors.push('Project needs at least one scene.');
  const charIds = new Set(p.characters.map((c) => c.id));
  const propIds = new Set(p.props.map((prop) => prop.id));
  p.scenes.forEach((s, i) => {
    if (!s.cast.length) errors.push(`Scene ${i + 1} (${s.id}): no cast.`);
    s.cast.forEach((c) => {
      if (!charIds.has(c.charId)) errors.push(`Scene ${i + 1} (${s.id}): unknown character "${c.charId}".`);
    });
    s.props.forEach((prop, j) => {
      if (!prop.propId || !propIds.has(prop.propId)) errors.push(`Scene ${i + 1} (${s.id}) prop ${j + 1}: unknown prop "${prop.propId || ''}".`);
      if (![prop.x, prop.y, prop.z, prop.rotationY, prop.scale].every((value) => Number.isFinite(Number(value)))) errors.push(`Scene ${i + 1} (${s.id}) prop ${j + 1}: invalid transform.`);
    });
    s.actions.forEach((a, j) => {
      if (!ACTIONS.includes(a.do)) errors.push(`Scene ${i + 1} (${s.id}) action ${j + 1}: unknown action "${a.do}".`);
      if (a.do === 'expression' && !EXPRESSIONS.includes(a.expression)) errors.push(`Scene ${i + 1} (${s.id}) action ${j + 1}: unknown expression "${a.expression || ''}".`);
      if (!charIds.has(a.charId)) errors.push(`Scene ${i + 1} (${s.id}) action ${j + 1}: unknown character "${a.charId}".`);
      if (a.at + a.dur > s.duration + 0.001) errors.push(`Scene ${i + 1} (${s.id}) action ${j + 1}: ends after the scene ends.`);
    });
    s.camera.forEach((c, j) => {
      if (!SHOTS.includes(c.shot)) errors.push(`Scene ${i + 1} (${s.id}) camera ${j + 1}: unknown shot "${c.shot}".`);
      if (c.at + c.dur > s.duration + 0.001) errors.push(`Scene ${i + 1} (${s.id}) camera ${j + 1}: ends after the scene ends.`);
    });
    if (!ENVIRONMENTS.includes(s.environment.type)) errors.push(`Scene ${i + 1} (${s.id}): unknown environment "${s.environment.type}".`);
  });
  return { ok: errors.length === 0, errors, project: p };
}

// A ready-to-render demo matching the classic classroom brief:
// wide -> push in -> medium -> close-up -> board.
function sampleProject() {
  return normalizeProject({
    title: 'Meet your teacher',
    orientation: '16:9',
    resolution: '1080p',
    characters: [{ ...DEFAULT_CHARACTER }, { ...DEFAULT_CHARACTER, id: 'student1', name: 'Ada', shirt: '#e2725b', trousers: '#31436b' }],
    scenes: [
      {
        id: 's1',
        duration: 13,
        environment: { type: 'classroom', seed: 4 },
        cast: [
          { charId: 'teacher1', x: 0.5, z: 0, facing: 1 },
          { charId: 'student1', x: -2.4, z: 1.2, facing: 1 },
        ],
        actions: [
          { charId: 'teacher1', do: 'wave', at: 0.4, dur: 1.4 },
          { charId: 'teacher1', do: 'talk', at: 2.5, dur: 4.5 },
          { charId: 'teacher1', do: 'present', at: 8.0, dur: 3.0, target: 'board' },
          { charId: 'student1', do: 'nod', at: 6.0, dur: 1.0 },
        ],
        camera: [
          { do: 'shot', shot: 'wide', at: 0, dur: 4 },
          { do: 'shot', shot: 'medium', target: 'teacher1', at: 4, dur: 3 },
          { do: 'shot', shot: 'closeUp', target: 'teacher1', at: 7, dur: 3 },
          { do: 'shot', shot: 'medium', target: 'board', at: 10, dur: 3 },
        ],
        dialogue: [{ who: 'teacher1', text: 'Welcome to Shiney Brain Academy!' }],
      },
    ],
  });
}

module.exports = {
  ORIENTATIONS, RESOLUTIONS, ENVIRONMENTS, SHOTS, ACTIONS, EXPRESSIONS, EASINGS,
  DEFAULT_CHARACTER, DEFAULT_SCENE,
  outputSize, normalizeProject, normalizeCharacter, normalizeScene,
  projectDuration, sceneStart, validateProject, sampleProject,
};
