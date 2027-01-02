// Template Studio — topic-to-video planner.
//
// Turns a topic into a complete template-style video: an LLM (or deterministic
// fallback) narration script, a scene-by-scene storyboard sized to the target
// duration, and a per-scene spec for the ORIGINAL upstream template renderer
// (vendor/claude-animation-skills). Every generated spec must pass
// validateUpstreamTemplateSpec — the same validator the queue worker uses —
// so a planned scene always renders.

import { estimateDurationSeconds } from '../motion/estimate.js';
import { TEMPLATE_CATALOG } from './catalog.mjs';
import { UPSTREAM_TEMPLATE_SPEC_DEFAULTS, validateUpstreamTemplateSpec } from './spec-contract.mjs';

const ANTHROPIC_BUILT_IN = ['savanna', 'steppe', 'sea', 'dune', 'ice', 'orbit', 'moon', 'mars'];
const SIMS_PAPERS = ['teal', 'mustard', 'rose', 'sky'];
const ROBLOX_BOARD_ALLOWED = /[^A-Za-z0-9!?+\-= ]/g;

// Target clip length per template, mirroring each build.py's duration lambda.
const CLIP_SECONDS = {
  kurzgesagt: 4.0, 'dan-koe': 4.2, breakdown: 4.2, graph: 4.0, 'map-route': 4.0,
  'low-poly': 4.8, minecraft: 4.0, 'minimalistic-graphics': 4.2, anthropic: 4.4,
  ps2: 4.4, roblox: 4.4, sims: 4.2, vox: 4.4,
};

function clean(value, max) {
  return String(value || '').replace(/\s+/g, ' ').trim().slice(0, max);
}

function upperClean(value, max) {
  return clean(value, max).toUpperCase().replace(ROBLOX_BOARD_ALLOWED, '').trim();
}

function hex(seed, fallback) {
  // Deterministic, spec-safe hex colour from a seed.
  const n = (Number(seed) || 0) >>> 0;
  const palette = ['#F08A5D', '#2f7cf6', '#ffd800', '#e0261c', '#2873a6', '#06d6a0', '#c77dff', '#f72585', '#f4c542'];
  return palette[n % palette.length] || fallback;
}

function splitSentences(text) {
  return String(text || '').replace(/\s+/g, ' ').split(/(?<=[.!?])\s+/).map((s) => s.trim()).filter(Boolean);
}

function keyTerms(narration, count) {
  const stop = new Set('the a an and or but of to in on at for with by from is are was were be been it its this that these those you your we our they their not no do does did can could will would should just very really more most some any all what which who how when where why'.split(' '));
  const words = String(narration || '').split(/\s+/)
    .map((w) => w.replace(/[^\p{L}\p{N}-]/gu, ''))
    .filter((w) => w.length > 3 && !stop.has(w.toLowerCase()));
  const seen = new Set();
  const unique = words.filter((w) => { const key = w.toLowerCase(); if (seen.has(key)) return false; seen.add(key); return true; });
  return unique.slice(0, count);
}

function numbersIn(narration) {
  return Array.from(String(narration || '').matchAll(/\b\d+(?:[.,]\d+)?\b/g))
    .map((m) => Number(m[0].replace(',', '.')))
    .filter((n) => Number.isFinite(n));
}

function shortHeading(sentence, words = 6) {
  const withoutLead = clean(sentence, 200).replace(/^[^\p{L}\p{N}]+/u, '');
  const parts = withoutLead.split(/\s+/).filter(Boolean);
  return parts.slice(0, words).join(' ');
}

// ---------------------------------------------------------------------------
// Per-template spec writers. Each receives {scene, topic, index, count, seed}
// where scene = {heading, narration, terms, numbers}. All output values are
// derived from the real script content — no invented statistics.
const SCENE_SPEC_WRITERS = {
  kurzgesagt({ scene, seed }) {
    const heading = shortHeading(scene.narration, 10).replace(/[.!?]+$/, '');
    const words = heading.split(/\s+/);
    const lines = [];
    if (words.length <= 3) lines.push(clean(heading, 32));
    else {
      const third = Math.ceil(words.length / 3);
      lines.push(clean(words.slice(0, third).join(' '), 32));
      lines.push(clean(words.slice(third, third * 2).join(' '), 32));
      if (words.length > third * 2) lines.push(clean(words.slice(third * 2).join(' '), 32));
    }
    const terms = scene.terms.length ? scene.terms : ['study', 'smart'];
    return { lines, tag: clean(terms[0], 18).toUpperCase() || 'SBA' };
  },

  'dan-koe'({ scene, index, seed }) {
    const heading = shortHeading(scene.narration, 7).toLowerCase();
    const words = heading.split(/\s+/);
    return {
      lines: [clean(words.slice(0, 4).join(' ') || 'one choice.', 34), clean(words.slice(4).join(' ') || 'then the next.', 34)].filter(Boolean),
      depth: 6 + (index % 5),
      seed: ((Number(seed) || 5) + index * 3) % 97,
      light: index % 2 === 1,
    };
  },

  breakdown({ scene, topic, seed }) {
    const terms = [...scene.terms];
    while (terms.length < 6) terms.push(['Focus', 'Practice', 'Review', 'Recall', 'Progress', 'Consistency'][terms.length]);
    const labels = terms.slice(0, 6).map((term, i) => [clean(term, 16), clean(scene.terms[i + 1] ? `step ${i + 1}` : `part ${i + 1}`, 22)]);
    return {
      title: clean(topic, 16) || 'Lesson',
      subtitle: clean(scene.heading || 'Exploded view', 40),
      labels,
      time: 'SBA',
      date: clean(shortHeading(scene.narration, 4), 30),
      accent: hex(seed, '#F08A5D'),
    };
  },

  graph({ scene, seed }) {
    // Honest data: word counts of the storyboard sentences. When the script
    // itself contains numbers, chart those instead. Never invents statistics.
    const scriptNumbers = scene.numbers.filter((n) => n >= 0).slice(0, 5);
    let values = scriptNumbers;
    let suffix = '';
    if (values.length < 2) {
      suffix = ' words';
      const sentences = splitSentences(scene.narration);
      values = sentences.map((s) => s.split(/\s+/).length).slice(0, 5);
      if (values.length < 2) {
        // Single short sentence: chart the word counts of its two halves.
        const words = String(scene.narration || '').split(/\s+/).filter(Boolean);
        const half = Math.ceil(words.length / 2);
        values = [half, Math.max(1, words.length - half)];
      }
    }
    const labels = values.map((_, i) => scene.terms[i] || `beat ${i + 1}`);
    return {
      label: scriptNumbers.length >= 2 ? 'Numbers from this lesson' : 'Words per half of this beat',
      values,
      labels: labels.map((l) => clean(l, 14)),
      final: null, prefix: '', suffix,
      decimals: 0, dark: false,
    };
  },

  'map-route'({ scene, topic, index, count, seed }) {
    const stops = [...scene.terms];
    while (stops.length < 5) stops.push(['Start', 'Learn', 'Practice', 'Review', 'Finish'][stops.length]);
    return {
      destination: clean(scene.heading || topic, 26) || 'Mastery',
      minutes: Math.max(1, Math.round((count * 4.2) / 60 * 10) / 10),
      distance: count,
      unit: 'stops',
      places: stops.slice(0, 5).map((s) => clean(s, 24)),
      accent: hex(seed, '#2f7cf6'),
      seed: ((Number(seed) || 7) + index) % 89,
    };
  },

  'low-poly'({ scene, topic, index, count, seed }) {
    const heading = shortHeading(scene.narration, 8).replace(/[.!?]+$/, '');
    const words = heading.split(/\s+/);
    const sign = upperClean(topic, 20) || 'SBA';
    const safe = (value) => String(value || '').replace(/[^A-Za-z0-9 .\-]/g, '').slice(0, 9) || 'STEP';
    return {
      lines: [clean(words.slice(0, 4).join(' '), 28), clean(words.slice(4, 8).join(' '), 28)].filter(Boolean).slice(0, 2),
      sign,
      prev: safe(index > 0 ? shortHeading(scene.narration, 2) : 'START'),
      next: safe(index < count - 1 ? 'NEXT' : 'FINISH'),
      snow: (Number(seed) + index) % 3 === 0,
    };
  },

  minecraft({ scene }) {
    const heading = shortHeading(scene.narration, 8).replace(/[.!?]+$/, '');
    const words = heading.split(/\s+/);
    return {
      lines: [clean(words.slice(0, 4).join(' '), 17) || 'build it', clean(words.slice(4, 7).join(' '), 9) || 'well'].slice(0, 2),
    };
  },

  'minimalistic-graphics'({ scene, count }) {
    const heading = shortHeading(scene.narration, 8).replace(/[.!?]+$/, '').toLowerCase();
    const words = heading.split(/\s+/);
    return {
      lines: [clean(words.slice(0, 5).join(' ') || 'every step matters.', 34), clean(words.slice(5).join(' ') || 'progress adds up.', 34)].filter(Boolean).slice(0, 2),
      steps: Math.max(3, Math.min(7, count)),
      light: false,
    };
  },

  anthropic({ scene, seed }) {
    return {
      // 2 worlds is the software-GL-safe shape (3+ crash SwiftShader).
      title: clean(scene.heading || 'Keep going', 16) || 'Keep going',
      worlds: [ANTHROPIC_BUILT_IN[(Number(seed) || 0) % ANTHROPIC_BUILT_IN.length], ANTHROPIC_BUILT_IN[(Number(seed) || 0 + 3) % ANTHROPIC_BUILT_IN.length]],
      grain: 0,
    };
  },

  ps2({ scene, index, seed }) {
    return {
      title: clean(upperClean(scene.heading || 'MISSION PASSED', 16), 16) || 'PASSED',
      sub: clean(shortHeading(scene.narration, 5), 26),
      prompt: 'Press ✕ to study',
      plate: upperClean(scene.terms[0] || 'SBA', 7) || 'SBA',
      car: hex(seed, '#d8c49a'),
      cardigan: hex((Number(seed) || 0) + 7, '#e0568c'),
      stars: Math.max(1, Math.min(5, 3 + (index % 3))),
    };
  },

  roblox({ scene, index, seed }) {
    const heading = shortHeading(scene.narration, 6).replace(/[.!?]+$/, '');
    const words = heading.split(/\s+/).map((w) => clean(w, 14));
    const last = words.length > 1 ? words.pop() : words[0];
    return {
      lines: [clean(words.slice(0, 2).join(' ') || 'level up', 14), clean(words.slice(2, 4).join(' '), 14), clean(last || 'NOW', 8)].filter(Boolean).slice(0, 3),
      oof: 'oof',
      board: [upperClean(scene.terms[0] || 'STUDY', 9), upperClean(scene.terms[1] || 'DAILY', 9)].filter(Boolean),
      hoodie: hex(seed, '#2f6bff'),
      beanie: hex((Number(seed) || 0) + 11, '#ffc928'),
    };
  },

  sims({ scene, index, seed }) {
    // "New skill: X" is capped at 19 characters by the template's message box.
    const skill = clean(scene.terms[0] || 'Studying', 8) || 'Study';
    const needs = [...scene.terms.slice(1, 5)];
    while (needs.length < 4) needs.push(['Focus', 'Fun', 'Energy', 'Comfort'][needs.length]);
    return {
      lines: [`New skill: ${skill}`, `level ${index}`],
      needs: needs.slice(0, 4).map((n) => clean(n, 8)),
      wallpaper: SIMS_PAPERS[(Number(seed) + index) % SIMS_PAPERS.length],
      shirt: hex((Number(seed) || 0) + index * 5, '#6a5136'),
    };
  },

  vox({ scene, topic, seed }) {
    const heading = shortHeading(scene.narration, 8).replace(/[.!?]+$/, '');
    const words = heading.split(/\s+/);
    const title = [clean(words.slice(0, 2).join(' '), 16) || 'Why', clean(words.slice(2, 5).join(' '), 16) || 'it works'].slice(0, 2);
    const highlight = clean(words[0] || (title[0] || '').split(/\s+/)[0] || title[0], 16);
    return {
      title,
      highlight: title.some((line) => line.includes(highlight)) ? highlight : clean(title[0], 16),
      label: clean(scene.numbers[0] ? `${scene.numbers[0]} units` : 'the lesson', 18),
      region: upperClean(topic, 10) || 'SBA',
      from: clean(scene.terms[0] || 'START', 12) || 'START',
      to: clean(scene.terms[1] || 'MASTERY', 12) || 'MASTERY',
      accent: hex(seed, '#ffd800'),
      line: hex((Number(seed) || 0) + 5, '#e0261c'),
    };
  },
};

// ---------------------------------------------------------------------------
// Script generation with deterministic fallback.
function fallbackScript(topic, targetDurationSeconds) {
  const t = clean(topic, 120) || 'this skill';
  const beats = [
    `Here is the honest truth about ${t}.`,
    'Most people ignore it because it looks too simple.',
    'The basics carry almost all of the results.',
    'Learn the core idea first, before anything fancy.',
    'Practice it a little every single day.',
    'Test yourself instead of rereading.',
    'Review your mistakes after one day, then three, then a week.',
    'Teach it to someone else in your own words.',
    'That loop is how the top students actually win.',
    'Start it today, not someday.',
  ];
  const target = Math.max(20, Math.min(600, Number(targetDurationSeconds) || 30));
  const wanted = Math.max(4, Math.round(target / 6));
  return beats.slice(0, Math.min(beats.length, wanted)).join(' ');
}

async function generateScript(topic, targetDurationSeconds, sourceMaterial) {
  const { generateWithFallback } = await import('../llmFallbackChain.js');
  const target = Math.max(20, Math.min(600, Number(targetDurationSeconds) || 30));
  const wordBudget = Math.round(target * 2.4);
  const prompt = `Write a short narration script for a stylised educational template video for Shiney Brain Academy.

Topic: "${topic}"${sourceMaterial ? `\nSource material (use only facts found here):\n${String(sourceMaterial).slice(0, 4000)}` : ''}
Rules:
- About ${wordBudget} spoken words total.
- Short punchy sentences of 2 to 10 words each; every sentence must stand alone as ONE visual beat.
- Include at least one universally true number or percentage, but never invent statistics.
- End with one imperative call to action.
- No markdown, no headings, no scene labels — plain sentences only.`;
  const script = await generateWithFallback(prompt, { maxTokens: 2000, temperature: 0.75 });
  const text = String(script || '').trim();
  if (splitSentences(text).length < 3) throw new Error('Generated script was too short.');
  return text;
}

export function writeSceneSpec(templateId, { scene, topic, index, count, seed }) {
  const writer = SCENE_SPEC_WRITERS[templateId];
  if (!writer) throw new Error(`No scene spec writer for template "${templateId}".`);
  const spec = writer({ scene, topic: topic || '', index, count, seed });
  // The same validator the queue worker uses — a planned scene must render.
  validateUpstreamTemplateSpec(templateId, spec);
  return spec;
}

export function planTemplateVideo({ topic, templateId, targetDurationSeconds = 30, script = null, seed = 7 }) {
  const template = TEMPLATE_CATALOG.find((t) => t.id === templateId);
  if (!template) throw new Error(`Unknown template "${templateId}".`);
  const clipSeconds = CLIP_SECONDS[templateId] || 4.2;
  const target = Math.max(15, Math.min(600, Number(targetDurationSeconds) || 30));
  const sentenceBudget = Math.max(4, Math.round(target / clipSeconds));
  return {
    templateId,
    topic: clean(topic, 180),
    templateName: template.name,
    targetDurationSeconds: target,
    clipSeconds,
    sentenceBudget,
    script: script || null, // filled asynchronously by planTemplateVideoAsync
    seed: Number(seed) || 7,
  };
}

export async function planTemplateVideoWithScript({ topic, templateId, targetDurationSeconds = 30, script = null, sourceMaterial = '', seed = 7 }) {
  const base = planTemplateVideo({ topic, templateId, targetDurationSeconds, seed });
  let narration = String(script || '').trim();
  let usedAI = false;
  let llmError = null;
  if (narration.length < 40) {
    try {
      narration = await generateScript(base.topic, base.targetDurationSeconds, sourceMaterial);
      usedAI = true;
    } catch (error) {
      llmError = error.message;
      narration = fallbackScript(base.topic, base.targetDurationSeconds);
    }
  }

  // Storyboard: one sentence per visual beat, sized to the clip budget.
  const sentences = splitSentences(narration).slice(0, Math.max(4, base.sentenceBudget * 2));
  if (!sentences.length) throw new Error('The script produced no sentences to storyboard.');
  const scenes = [];
  let cursor = 0;
  while (cursor < sentences.length && scenes.length < base.sentenceBudget) {
    // Pack 1-2 short sentences per clip so narration roughly fits the clip.
    let pack = [sentences[cursor]];
    cursor += 1;
    const next = sentences[cursor];
    if (next && (pack[0].split(/\s+/).length + next.split(/\s+/).length) <= 11 && cursor < sentences.length) {
      pack.push(next);
      cursor += 1;
    }
    const narrationText = pack.join(' ');
    const heading = shortHeading(narrationText, 6).replace(/[.!?]+$/, '');
    scenes.push({
      id: `scene-${scenes.length + 1}`,
      index: scenes.length,
      heading,
      narration: narrationText,
      terms: keyTerms(narrationText, 8),
      numbers: numbersIn(narrationText),
      estimatedSeconds: Number(estimateDurationSeconds(narrationText).toFixed(3)),
    });
  }

  // Per-scene template specs (validated).
  const seedNumber = (Number(seed) || 7) >>> 0;
  for (const scene of scenes) {
    scene.spec = writeSceneSpec(templateId, {
      scene, topic: base.topic, index: scene.index, count: scenes.length, seed: seedNumber + scene.index,
    });
  }

  const totalSeconds = scenes.length * base.clipSeconds;
  return {
    ...base,
    script: narration,
    usedAI,
    llmError,
    scenes,
    plannedTotalSeconds: Number(totalSeconds.toFixed(2)),
  };
}

export { CLIP_SECONDS, SCENE_SPEC_WRITERS };
