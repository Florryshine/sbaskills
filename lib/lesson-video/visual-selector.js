// lib/lesson-video/visual-selector.js
//
// Lesson Video Engine — module D: Intelligent Visual Selection.
//
// Chooses the producing executor for every scene. Cost-aware policy:
// never spend an expensive path when an existing engine explains the
// concept better:
//   • equation / derivation scenes → whiteboard-engine (progressive
//     hand-drawn term-by-term build is exactly what it exists for)
//   • character demonstration scenes → native flat-vector character beat
//     (stickman/cartoon payload generation needs their dedicated LLM
//     planners with their own validators — wired via LVE_EXECUTORS when
//     enabled; until then the native renderer demonstrates the action)
//   • diagrams, processes, compares, stats, maps, hooks, recaps →
//     native flat-vector explainer (the new renderer this engine adds)
//
// The whiteboard hand-off is deterministic: scene plans are converted
// into the whiteboard DSL grammar (scene/heading/equation/arrow/text/
// bullet/highlight directives) that whiteboard-engine/src/script/
// parser.ts already validates — no second LLM call, no payload drift.
//
// Executor availability is env-gated (LVE_EXECUTORS) so deployments can
// pin the engine to native-only while workers for other engines are
// offline. Absent executors degrade to native — the pipeline never
// hard-fails on an executor being unavailable.

import { EXECUTORS } from './schema.js';

const DEFAULT_ENABLED = {
  native: true,
  whiteboard: true,
  stickman: false, // payload generation planned for a follow-up phase
  cartoon: false,  // payload generation planned for a follow-up phase
  motion: false,  // direction-engine reuse planned for a follow-up phase
};

export function executorAllowList() {
  const raw = process.env.LVE_EXECUTORS;
  if (!raw) return { ...DEFAULT_ENABLED };
  const wanted = raw.split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
  const allow = { native: true };
  EXECUTORS.forEach((id) => {
    if (wanted.includes(id)) allow[id] = true;
  });
  if (wanted.includes('all')) return { native: true, whiteboard: true, stickman: true, cartoon: true, motion: true };
  return allow;
}

// Which scene types this engine delegates to the whiteboard renderer.
const WHITEBOARD_SCENE_TYPES = new Set(['equation', 'diagram']);

export function selectExecutor(scene, allow = executorAllowList()) {
  if (!scene || typeof scene !== 'object') return 'native';
  // An explicit executor wins only if that executor is enabled.
  if (scene.executor && allow[scene.executor]) return scene.executor;
  if (WHITEBOARD_SCENE_TYPES.has(scene.type) && allow.whiteboard) return 'whiteboard';

  return 'native';
}

export function selectExecutors(project, allow = executorAllowList()) {
  const scenes = (project && Array.isArray(project.scenes) ? project.scenes : []).map((scene) => ({
    sceneId: scene.id,
    type: scene.type,
    executor: selectExecutor(scene, allow),
  }));
  return {
    allow,
    selections: scenes,
    summary: scenes.reduce((acc, s) => {
      acc[s.executor] = (acc[s.executor] || 0) + 1;
      return acc;
    }, {}),
  };
}

// ---- Whiteboard DSL emission (deterministic) --------------------------

const wbSafe = (text) => String(text || '').replace(/\n+/g, ' ').replace(/[‑–—]/g, '-').trim();
const wbHeading = (text) => wbSafe(text).toUpperCase().slice(0, 60);

/**
 * Convert a LessonVideoProject into a complete whiteboard-engine DSL
 * script for the scenes whose executor is whiteboard. Returns
 * { script, sceneIds } — script is a valid DSL document per
 * whiteboard-engine/src/script/parser.ts, with the `sync:` anchors the
 * engine uses to time draws against narration words.
 */
export function emitWhiteboardScript(project, allow = executorAllowList()) {
  const lines = [];
  const meta = project || {};
  lines.push(`@title ${wbSafe(meta.title || 'Lesson')}`);
  if (meta.subject) lines.push(`@subject ${wbSafe(meta.subject)}`);
  const sceneIds = [];
  (meta.scenes || []).forEach((scene) => {
    const executor = selectExecutor(scene, allow);
    if (executor !== 'whiteboard') return;
    sceneIds.push(scene.id);
    const layout = scene.type === 'equation' ? 'equation' : scene.type === 'diagram' ? 'diagram' : 'concept';
    lines.push(`scene ${layout}`);
    if (scene.narration) lines.push(`narration: ${wbSafe(scene.narration)}`);

    if (scene.type === 'equation' && scene.equation) {
      (scene.equation.lines || []).forEach((line) => {
        // equation: V = I × R ->[light] 16 = 8 × 2
        const eq = (line.terms || []).map((t) => t.text).join(' ');
        if (eq) lines.push(`equation: ${wbSafe(eq)}${/[=<>]/.test(eq) ? '' : ''}`);
      });
      const head = scene.equation.lines && scene.equation.lines[0];
      const firstTerm = head && head.terms && head.terms.find((t) => t.text);
      if (firstTerm && scene.narration) {
        lines.push(`draw: ${suggestDrawFor(scene)} sync: ${syncPhrase(scene, firstTerm.text)}`);
      }
    }
    if (scene.type === 'diagram' && scene.diagram) {
      const d = scene.diagram;
      (d.nodes || []).forEach((n) => {
        if (n.label) lines.push(`text: ${wbSafe(n.label).slice(0, 40)} at: ${Math.round(n.x)},${Math.round(n.y)}`);
      });
      (d.arrows || []).forEach((a) => {
        const from = (d.nodes || []).find((n) => n.id === a.from);
        const to = (d.nodes || []).find((n) => n.id === a.to);
        if (from && to) {
          lines.push(
            `arrow: from:${Math.round(from.x)},${Math.round(from.y)} to:${Math.round(to.x)},${Math.round(to.y)}` +
            `${a.label ? ` label: ${wbSafe(a.label).slice(0, 30)}` : ''}${a.curve === 'straight' ? ' style:straight' : ''}`,
          );
        }
      });
      if (d.flowLabel && scene.narration) {
        lines.push(`highlight: ${wbSafe(d.flowLabel).slice(0, 40)} style:underline`);
      }
    }
    if (scene.type === 'recap' && scene.recap) {
      lines.push(`heading: ${wbHeading('Remember this')}`);
      (scene.recap.items || []).slice(0, 6).forEach((item, i) => {
        lines.push(`bullet: ${wbSafe(item).slice(0, 80)}${i === 0 && scene.narration ? ` sync: ${syncPhrase(scene, '')}` : ''}`);
      });
    }
    if (scene.type === 'process' && scene.process) {
      lines.push(`heading: ${wbHeading((scene.process.steps || [])[0] ? 'Step by step' : 'Steps')}`);
      (scene.process.steps || []).forEach((step) => {
        if (step.text) lines.push(`bullet: ${wbSafe(step.text).slice(0, 80)}`);
      });
    }
    if (scene.type === 'statement' && scene.statement && scene.statement.headline) {
      lines.push(`heading: ${wbHeading(scene.statement.headline)}`);
      if (scene.statement.accentWord) lines.push(`highlight: ${wbSafe(scene.statement.accentWord)} style:circle`);
    }
    if (scene.type === 'title' && scene.title) {
      lines.push(`heading: ${wbHeading(scene.title.headline || meta.title)}`);
      if (scene.title.subjectTag) lines.push(`sub: ${wbSafe(scene.title.subjectTag).slice(0, 60)}`);
    }
  });
  return { script: lines.join('\n'), sceneIds };
}

function suggestDrawFor(scene) {
  // Map to an illustration id that exists in the whiteboard registry
  // (subject-agnostic defaults; planner-prompt has the full catalog).
  const subjectHints = {
    biology: 'cell-simple', physics: 'bohr-atom', chemistry: 'beaker',
    mathematics: 'axes', geography: 'earth', history: 'scroll',
  };
  const subject = String((scene && scene.subject) || '').toLowerCase();
  return subjectHints[subject] || 'lightbulb';
}

function syncPhrase(scene, term) {
  // Prefer the accent word/first term so the draw lands when narration
  // says the key word; fall back to the first 4 narration words.
  const word = String(term || '').trim().split(/\s+/)[0];
  if (word && new RegExp(`\\b${word}`, 'i').test(String(scene.narration || ''))) return word;
  return String(scene.narration || '').split(/\s+/).slice(0, 4).join(' ');
}

/**
 * Build the full production manifest: every scene with its executor and
 * (for whiteboard scenes) the DSL segment. The worker renders native
 * scenes itself and hands whiteboard scenes to the whiteboard CLI.
 */
export function buildProductionManifest(project, allow = executorAllowList()) {
  const wb = emitWhiteboardScript(project, allow);
  return {
    schemaVersion: 1,
    executors: allow,
    whiteboardScript: wb.script,
    whiteboardSceneIds: wb.sceneIds,
    scenes: (project.scenes || []).map((scene) => ({
      id: scene.id,
      type: scene.type,
      executor: selectExecutor(scene, allow),
    })),
  };
}
