// lib/lesson-video/schema.js
//
// Lesson Video Engine (LVE) — the project schema contract.
//
// LVE is the orchestrating "topic in → finished educational video out"
// engine. It does not replace the repo's specialist engines; it plans a
// lesson and delegates scenes to the best existing executor (whiteboard,
// stickman, cartoon, motion-graphics) wherever they fit, and renders the
// remaining scene types itself in a flat-vector explainer style (the
// FuseSchool-style grammar researched in research/video-analyses.md).
//
// This module is deliberately dependency-free (pure data validation +
// normalization) so it can be imported by: the Next.js API route (fast
// validation before insert), the Bun worker, the LLM reflect loop, and
// node --test contract tests. Follows the repo convention established by
// lib/story-animation/schema.mjs and visual-learning-engine
// src/script/schema.ts: normalize clamps unsafe values, validate returns
// a string[] of problems (empty = valid) so the planner can feed them
// back into the next prompt attempt.

export const LESSON_VIDEO_VERSION = 1;
export const LESSON_FPS = 30;

// ---- Scene grammar ----------------------------------------------------
// Twelve scene types, each matching a documented visual-teaching purpose
// (see research/video-analyses.md §"Scene grammar"). The planner mixes
// them so no two consecutive scenes share a type (except deliberate
// process chains), which is one of the pacing rules that keeps the
// reference videos engaging.

export const SCENE_TYPES = [
  'title',      // diagonal-split opening + concept badge roadmap
  'hook',       // bold question that creates curiosity
  'statement',  // giant headline + accent word (definitions)
  'diagram',    // colour-coded parts, arrows, progressive build
  'process',    // numbered steps, reading-direction flow
  'compare',    // split-screen versus (misconception confrontation)
  'equation',   // term-by-term colour-coded build / worked example
  'character',  // narrative demonstration beat (delegated to an executor)
  'stat',       // count-up number with mandatory source attribution
  'map',        // geography/history journeys and timelines
  'recap',      // sequential check-draws of key points
  'outro',      // memorable closing line + CTA
];

export const EXECUTORS = [
  'native',     // LVE's own flat-vector renderer (always available)
  'whiteboard', // whiteboard-engine v3 DSL (derivations, worked math)
  'stickman',   // stickman-engine SceneScript (narrative demonstrations)
  'cartoon',    // cartoon-studio storyboard (expressive cast scenes)
  'motion',     // motion-graphics direction engine (kinetic/stat scenes)
];

// Scenes that may only be planned for an executor that actually produces
// MP4s today (see research/architecture-report.md §1.1). stick-figure and
// zach-3d are deliberately absent: their workers require an admin
// approval gate, and LVE never bypasses a human gate.
const EXECUTOR_BY_DEFAULT = {
  whiteboard: true,
  stickman: true,
  cartoon: true,
  motion: true,
  native: true,
};

export const TRANSITIONS = [
  'cut', 'fade', 'wipe', 'flash', 'slide', 'push', 'iris', 'zoom',
];

const QUANTITY_COLOR_ROLES = ['accent', 'secondary', 'highlight', 'surface'];

// ---- Normalization ----------------------------------------------------

const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
const validHex = (value, fallback) =>
  /^#[0-9a-f]{6}$/i.test(value || '') ? value : fallback;
const str = (v, max, fallback = '') =>
  typeof v === 'string' ? v.slice(0, max) : fallback;
const num = (v, fallback) => (Number.isFinite(Number(v)) ? Number(v) : fallback);

export const DEFAULT_LESSON_PROJECT = {
  version: LESSON_VIDEO_VERSION,
  title: 'How does the human heart pump blood?',
  subject: 'biology',
  audience: 'secondary school students',
  aspect: '16:9',
  fps: LESSON_FPS,
  palette: {
    background: '#5B4FA8',
    accent: '#F2A72E',
    text: '#FFFFFF',
    secondary: '#3BBFBF',
    highlight: '#E8402A',
    surface: '#F5A623',
  },
  quantities: [
    { label: 'V', color: '#F2A72E' },
    { label: 'I', color: '#E8402A' },
    { label: 'R', color: '#3BBFBF' },
  ],
  scenes: [
    {
      id: 's1-title',
      type: 'title',
      narration: 'In this lesson, we are going to learn how the heart pumps blood.',
      background: '#5B4FA8',
      transition: 'fade',
      title: { headline: 'THE HEART', subjectTag: 'Biology', badges: ['Heart', 'Blood', 'Circulation'] },
    },
    {
      id: 's2-hook',
      type: 'hook',
      narration: 'Your heart beats about one hundred thousand times a day. What is it actually doing?',
      background: '#2E8B6E',
      transition: 'slide',
      hook: { question: 'WHAT DOES YOUR HEART ACTUALLY DO?', accentWord: 'HEART' },
    },
  ],
};

function normalizePalette(raw) {
  const d = DEFAULT_LESSON_PROJECT.palette;
  const p = raw && typeof raw === 'object' ? raw : {};
  return {
    background: validHex(p.background, d.background),
    accent: validHex(p.accent, d.accent),
    text: validHex(p.text, d.text),
    secondary: validHex(p.secondary, d.secondary),
    highlight: validHex(p.highlight, d.highlight),
    surface: validHex(p.surface, d.surface),
  };
}

function normalizeQuantities(raw) {
  if (!Array.isArray(raw)) return DEFAULT_LESSON_PROJECT.quantities.slice(0, 3);
  return raw.slice(0, 8).map((q, i) => {
    const item = q && typeof q === 'object' ? q : {};
    return {
      label: str(item.label, 6, `Q${i + 1}`).toUpperCase(),
      // Quantities get identity colour-coding (the strongest single lesson
      // from reference video 2): each physical quantity keeps one colour
      // for the whole video.
      color: validHex(item.color, null) ||
        [DEFAULT_LESSON_PROJECT.palette.accent, DEFAULT_LESSON_PROJECT.palette.highlight, DEFAULT_LESSON_PROJECT.palette.secondary][i % 3],
    };
  });
}

function normalizeSceneBlock(scene, index) {
  const s = scene && typeof scene === 'object' ? scene : {};
  const type = SCENE_TYPES.includes(s.type) ? s.type : 'statement';
  const block = {
    id: str(s.id, 48, `scene-${index + 1}`),
    type,
    // Provisional duration: the worker replaces it with the measured TTS
    // duration before rendering (the whiteboard engine's contract: real
    // audio wins, estimates never reach the timeline).
    durationSeconds: clamp(num(s.durationSeconds, 8), 3, 30),
    narration: str(s.narration, 900).trim(),
    caption: str(s.caption, 90),
    background: validHex(s.background, null), // null = derive from palette+index
    transition: TRANSITIONS.includes(s.transition) ? s.transition : 'fade',
    // executor stays unset unless explicitly planned; visual-selector routes by scene type.
    sfx: Array.isArray(s.sfx)
      ? s.sfx.slice(0, 4).map((cue) => ({
          type: str(cue && cue.type, 24, 'pop'),
          at: clamp(num(cue && cue.at, 0), 0, 30),
          strength: clamp(num(cue && cue.strength, 0.6), 0.1, 1),
        }))
      : [],
  };
  const b = s[type] && typeof s[type] === 'object' ? s[type] : null;
  switch (type) {
    case 'title':
      block.title = {
        headline: str(b && b.headline, 60, 'THIS LESSON').toUpperCase(),
        subjectTag: str(b && b.subjectTag, 24, 'Lesson'),
        badges: Array.isArray(b && b.badges) ? b.badges.slice(0, 6).map((x) => str(x, 24)).filter(Boolean) : [],
      };
      break;
    case 'hook':
      block.hook = {
        question: str(b && b.question, 120, 'WHY DOES THIS MATTER?').toUpperCase(),
        accentWord: str(b && b.accentWord, 20),
      };
      break;
    case 'statement':
      block.statement = {
        headline: str(b && b.headline, 90, 'KEY IDEA').toUpperCase(),
        accentWord: str(b && b.accentWord, 20),
        badges: Array.isArray(b && b.badges) ? b.badges.slice(0, 4).map((x) => str(x, 20)).filter(Boolean) : [],
      };
      break;
    case 'diagram':
      block.diagram = {
        // Nodes on a 0..1000 normalized canvas; renderer maps to the frame.
        nodes: Array.isArray(b && b.nodes) ? b.nodes.slice(0, 12).map((n, i) => ({
          id: str(n && n.id, 16, `n${i + 1}`),
          label: str(n && n.label, 24),
          x: clamp(num(n && n.x, (i + 1) * 80), 0, 1000),
          y: clamp(num(n && n.y, 500), 0, 1000),
          color: validHex(n && n.color, null) || QUANTITY_COLOR_ROLES[i % QUANTITY_COLOR_ROLES.length],
          pill: n && n.pill !== false,
        })) : [],
        arrows: Array.isArray(b && b.arrows) ? b.arrows.slice(0, 12).map((a, i) => ({
          from: str(a && a.from, 16, 'n1'),
          to: str(a && a.to, 16, 'n2'),
          label: str(a && a.label, 24),
          curve: a && a.curve === 'straight' ? 'straight' : 'curved',
        })) : [],
        flowLabel: str(b && b.flowLabel, 40),
      };
      break;
    case 'process':
      block.process = {
        steps: Array.isArray(b && b.steps) ? b.steps.slice(0, 8).map((p) => ({
          text: str(p && p.text, 60),
          emoji: str(p && p.emoji, 8),
        })).filter((p) => p.text) : [],
      };
      break;
    case 'compare':
      block.compare = {
        left: { label: str(b && b.left && b.left.label, 24, 'MYTH'), points: Array.isArray(b && b.left && b.left.points) ? b.left.points.slice(0, 4).map((x) => str(x, 60)) : [] },
        right: { label: str(b && b.right && b.right.label, 24, 'TRUTH'), points: Array.isArray(b && b.right && b.right.points) ? b.right.points.slice(0, 4).map((x) => str(x, 60)) : [] },
        versus: str(b && b.versus, 12, 'VS'),
      };
      break;
    case 'equation':
      block.equation = {
        lines: Array.isArray(b && b.lines) ? b.lines.slice(0, 4).map((line) => ({
          terms: Array.isArray(line && line.terms) ? line.terms.slice(0, 10).map((t) => ({
            text: str(t && t.text, 16),
            quantity: str(t && t.quantity, 6), // matches a quantities[] label for colour-coding
            pill: t && t.pill !== false,
          })).filter((t) => t.text) : [],
        })).filter((l) => l.terms.length) : [],
      };
      break;
    case 'character':
      block.character = {
        // executorPayload is opaque to LVE: the visual-selector fills it with
        // the chosen executor's native scene JSON (whiteboard DSL fragment,
        // stickman SceneScript, cartoon storyboard scene…).
        concept: str(b && b.concept, 120),
        executorPayload: (b && b.executorPayload && typeof b.executorPayload === 'object') ? b.executorPayload : null,
      };
      break;
    case 'stat':
      block.stat = {
        number: str(b && b.number, 16, '0'),
        prefix: str(b && b.prefix, 12),
        suffix: str(b && b.suffix, 12),
        headline: str(b && b.headline, 90).toUpperCase(),
        source: str(b && b.source, 120),
      };
      break;
    case 'map':
      block.map = {
        region: str(b && b.region, 48),
        route: Array.isArray(b && b.route) ? b.route.slice(0, 10).map((r) => ({
          label: str(r && r.label, 24),
          x: clamp(num(r && r.x, 500), 0, 1000),
          y: clamp(num(r && r.y, 500), 0, 1000),
        })) : [],
        timeline: Array.isArray(b && b.timeline) ? b.timeline.slice(0, 8).map((t) => ({
          year: str(t && t.year, 16),
          label: str(t && t.label, 60),
        })) : [],
      };
      break;
    case 'recap':
      block.recap = {
        items: Array.isArray(b && b.items) ? b.items.slice(0, 6).map((x) => str(x, 80)).filter(Boolean) : [],
      };
      break;
    case 'outro':
      block.outro = {
        headline: str(b && b.headline, 90, 'KEY TAKEAWAY').toUpperCase(),
        cta: str(b && b.cta, 90),
      };
      break;
    default:
      break;
  }
  return block;
}

export function normalizeLessonProject(input = {}) {
  const source = input && typeof input === 'object' ? input : {};
  const base = DEFAULT_LESSON_PROJECT;
  const scenes = Array.isArray(source.scenes) && source.scenes.length
    ? source.scenes
    : base.scenes;
  return {
    version: LESSON_VIDEO_VERSION,
    title: str(source.title, 120, base.title),
    subject: str(source.subject, 40, 'general'),
    audience: str(source.audience, 80, base.audience),
    aspect: ['16:9', '9:16', '1:1'].includes(source.aspect) ? source.aspect : '16:9',
    fps: LESSON_FPS,
    palette: normalizePalette(source.palette),
    quantities: normalizeQuantities(source.quantities),
    // Keep topic + research so the worker can re-run planners if needed.
    topic: str(source.topic, 200),
    scenes: scenes.slice(0, 40).map(normalizeSceneBlock),
  };
}

// ---- Validation --------------------------------------------------------
// Returns string[] problems. The planner feeds these back into the next
// LLM attempt (the whiteboard reflect-loop contract).

export function validateLessonProject(project) {
  const problems = [];
  const p = project && typeof project === 'object' ? project : {};
  if (!str(p.title, 200).trim()) problems.push('Project title is required.');
  if (!Array.isArray(p.scenes) || p.scenes.length < 3) {
    problems.push('A lesson needs at least 3 scenes.');
    return problems;
  }
  if (p.scenes.length > 40) problems.push('A lesson supports at most 40 scenes.');

  const seenIds = new Set();
  p.scenes.forEach((scene, i) => {
    const label = `Scene ${i + 1}${scene && scene.id ? ` (${scene.id})` : ''}`;
    if (!scene || typeof scene !== 'object') {
      problems.push(`${label}: not an object.`);
      return;
    }
    if (!SCENE_TYPES.includes(scene.type)) problems.push(`${label}: unknown scene type.`);
    if (seenIds.has(scene.id)) problems.push(`${label}: duplicate id ${scene.id}.`);
    seenIds.add(scene.id);
    if (!str(scene.narration, 900).trim() && scene.type !== 'title') {
      problems.push(`${label}: narration is required (title cards may open silently).`);
    }
    if (scene.type === 'title' && !(scene.title && str(scene.title.headline, 60))) {
      problems.push(`${label}: title scene needs a headline.`);
    }
    if (scene.type === 'diagram') {
      const nodes = (scene.diagram && scene.diagram.nodes) || [];
      const arrows = (scene.diagram && scene.diagram.arrows) || [];
      if (nodes.length < 2) problems.push(`${label}: diagram needs at least 2 nodes.`);
      const ids = new Set(nodes.map((n) => n.id));
      arrows.forEach((a, j) => {
        if (!ids.has(a.from) || !ids.has(a.to)) {
          problems.push(`${label}: arrow ${j + 1} references a missing node.`);
        }
      });
    }
    if (scene.type === 'process') {
      if (!(scene.process && scene.process.steps && scene.process.steps.length >= 2)) {
        problems.push(`${label}: process needs at least 2 steps.`);
      }
    }
    if (scene.type === 'compare') {
      const c = scene.compare || {};
      if (!(c.left && c.left.points && c.left.points.length) || !(c.right && c.right.points && c.right.points.length)) {
        problems.push(`${label}: compare needs points on both sides.`);
      }
    }
    if (scene.type === 'equation') {
      if (!(scene.equation && scene.equation.lines && scene.equation.lines.length)) {
        problems.push(`${label}: equation scene needs at least one line of terms.`);
      }
    }
    if (scene.type === 'stat') {
      // The honesty rule from the research: no unsourced numbers on screen.
      if (!(scene.stat && str(scene.stat.source, 120).trim())) {
        problems.push(`${label}: stat scene requires a source attribution.`);
      }
      if (scene.stat && !str(scene.stat.number, 16).trim()) {
        problems.push(`${label}: stat scene requires a number.`);
      }
    }
    if (scene.type === 'map') {
      const m = scene.map || {};
      if (!(m.route && m.route.length >= 2) && !(m.timeline && m.timeline.length >= 2)) {
        problems.push(`${label}: map scene needs a route or a timeline with at least 2 points.`);
      }
    }
    if (scene.type === 'recap') {
      if (!(scene.recap && scene.recap.items && scene.recap.items.length >= 2)) {
        problems.push(`${label}: recap needs at least 2 items.`);
      }
    }
    if (scene.type === 'character' && !(scene.character && str(scene.character.concept, 120).trim())) {
      problems.push(`${label}: character scene needs a concept description.`);
    }
    if (scene.executor && !EXECUTORS.includes(scene.executor)) {
      problems.push(`${label}: unknown executor ${scene.executor}.`);
    }
  });

  // Pacing contracts from the reference-video research:
  // (a) the video must open with title/hook and close with recap/outro;
  // (b) no two consecutive scenes of the same type except process chains.
  const first = p.scenes[0] && p.scenes[0].type;
  if (first !== 'title' && first !== 'hook') {
    problems.push('The lesson must open with a title or hook scene.');
  }
  const last = p.scenes[p.scenes.length - 1] && p.scenes[p.scenes.length - 1].type;
  if (last !== 'recap' && last !== 'outro') {
    problems.push('The lesson must close with a recap or outro scene.');
  }
  for (let i = 1; i < p.scenes.length; i += 1) {
    const a = p.scenes[i - 1] && p.scenes[i - 1].type;
    const b = p.scenes[i] && p.scenes[i].type;
    if (a === b && a !== 'process') {
      problems.push(`Scenes ${i} and ${i + 1}: consecutive ${a} scenes kill pacing — vary the scene type.`);
    }
  }
  // Character beats are the narrative variety that keeps attention (the
  // gym-man beat in reference video 1): at least one every 10 scenes.
  const hasCharacterBeat = p.scenes.some((s) => s && (s.type === 'character' || s.type === 'map'));
  if (p.scenes.length >= 8 && !hasCharacterBeat) {
    problems.push('Lessons of 8+ scenes need at least one character or map scene for narrative variety.');
  }
  return problems;
}

export function resolveExecutors(scene, { allowList } = {}) {
  // Returns the executor to use for a scene, degrading safely to native.
  const allow = allowList && typeof allowList === 'object'
    ? allowList
    : EXECUTOR_BY_DEFAULT;
  if (scene.executor && allow[scene.executor]) return scene.executor;
  return 'native';
}

export function lessonAspectSize(aspect) {
  if (aspect === '9:16') return { width: 1080, height: 1920 };
  if (aspect === '1:1') return { width: 1080, height: 1080 };
  return { width: 1920, height: 1080 };
}
