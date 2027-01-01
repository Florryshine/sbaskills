// Text Animation Video Engine — content planner.
//
// Turns a topic, a motivational message or a supplied script into a complete
// production plan: objective, audience, narration script and a scene-by-scene
// kinetic-typography storyboard with on-screen text, emphasis words, animation
// modes and timing. Deterministic fallback means planning still works with no
// LLM configured (usedAI: false).

import { wordsFor, estimateDurationSeconds } from '../motion/estimate.js';

export const TEXT_ANIMATION_INPUT_MODES = Object.freeze(['topic', 'message', 'script']);
export const TEXT_ANIMATION_PRESET_IDS = Object.freeze(['impact', 'editorial', 'neon', 'minimal', 'cinematic']);
export const TEXT_ANIMATION_MODES = Object.freeze(['auto', 'pop', 'wave', 'slam', 'bounce', 'spin', 'float', 'drop', 'rise']);
export const MAX_SCENES = 120;
export const MAX_SCENE_TEXT_WORDS = 8;

const STOP_WORDS = new Set(('a an the and or but if then than so because of to in on at for with by from as is are was were be been being this that these those ' +
  'it its you your we our they their he she his her not no do does did can could will would should just very really more most some any all what which who whom how when where why').split(' '));

function splitSentences(text) {
  return String(text || '')
    .replace(/\s+/g, ' ')
    .split(/(?<=[.!?…])\s+/)
    .map((part) => part.trim())
    .filter(Boolean);
}

function titleCaseWordList(sentence) {
  const words = String(sentence || '').replace(/[""''""]/g, '').split(/\s+/).filter(Boolean);
  const kept = words.slice(0, MAX_SCENE_TEXT_WORDS);
  if (kept.length < words.length) kept[kept.length - 1] += '…';
  return kept.join(' ');
}

function pickEmphasis(sentence) {
  const candidates = String(sentence || '').split(/\s+/)
    .map((word) => word.replace(/[^\p{L}\p{N}']/gu, ''))
    .filter((word) => word.length > 2 && !STOP_WORDS.has(word.toLowerCase()));
  if (!candidates.length) return null;
  return candidates.reduce((best, word) => (word.length > best.length ? word : best), candidates[0]);
}

function fallbackScript({ inputMode, text, targetDurationSeconds }) {
  const t = String(text || '').trim().replace(/\.$/, '');
  if (inputMode === 'message' && t) {
    return [
      `${t}.`,
      'Most people scroll past this truth in seconds.',
      'The ones who act on it move differently for years.',
      'Write it down. Say it out loud. Make it your standard.',
      'Small consistent steps beat loud intentions.',
      'Start now. Future you is watching.',
    ].join(' ');
  }
  const target = Math.max(20, Math.min(600, Number(targetDurationSeconds) || 30));
  const beats = [
    `Here is the fastest way to master ${t}.`,
    `First, understand the idea in one sentence.`,
    'Next, practise it in short focused bursts every day.',
    'Test yourself before you feel ready.',
    'Review your misses after one day, then three, then a week.',
    'Teach it to someone else in your own words.',
    'That is how the top students actually study.',
    'Start today, and keep the streak alive.',
  ];
  if (target <= 40) return beats.slice(0, 5).join(' ');
  if (target <= 90) return beats.join(' ');
  const extended = [...beats];
  const extras = [
    'Sleep is part of the work: your brain files the lesson overnight.',
    'Cut distractions before you start, not after you lose focus.',
    'Track every study session in one simple notebook.',
    'Progress compounds quietly before it becomes obvious.',
    'Consistency on boring days separates the best from the rest.',
  ];
  while (extended.length < Math.min(MAX_SCENES, Math.round(target / 7)) && extras.length) {
    extended.push(extras.shift());
  }
  return extended.join(' ');
}

async function generateScriptWithAI({ inputMode, text, targetDurationSeconds, audience }) {
  const { generateWithFallback } = await import('../llmFallbackChain.js');
  const target = Math.max(20, Math.min(600, Number(targetDurationSeconds) || 30));
  const wordBudget = Math.round(target * 2.4);
  const prompt = inputMode === 'message'
    ? `Write the narration for a short kinetic-typography motivational video for Shiney Brain Academy.

Core message: "${text}"
Audience: ${audience || 'Nigerian secondary school students'}.
Rules:
- About ${wordBudget} spoken words total in short punchy sentences.
- Each sentence must work as ONE screen beat of kinetic text.
- No markdown, no headings, no scene labels — plain sentences only.`
    : `Write the narration for a short educational kinetic-typography video for Shiney Brain Academy.

Topic: "${text}"
Audience: ${audience || 'Nigerian secondary school students'}.
Rules:
- About ${wordBudget} spoken words total in short punchy sentences (max 16 words each).
- Teach the idea step by step; each sentence must work as ONE screen beat.
- Include one concrete number or fact if it is universally true (no invented statistics).
- End with one clear call to action.
- No markdown, no headings, no scene labels — plain sentences only.`;
  const script = await generateWithFallback(prompt, { maxTokens: 2000, temperature: 0.8 });
  const trimmed = String(script || '').trim();
  if (splitSentences(trimmed).length < 3) throw new Error('Generated script was too short.');
  return trimmed;
}

export function deriveScenesFromScript(script, { animation = 'auto', sceneBudget = null } = {}) {
  const sentences = splitSentences(script);
  if (!sentences.length) throw new Error('The script produced no sentences to animate.');
  const modes = ['pop', 'wave', 'slam', 'bounce', 'spin', 'float', 'drop'];
  const scenes = sentences.slice(0, MAX_SCENES).map((sentence, index) => {
    const narration = sentence;
    const durationSeconds = Math.max(2, estimateDurationSeconds(narration));
    return {
      id: `scene-${index + 1}`,
      index,
      narration,
      text: titleCaseWordList(narration.replace(/^[^\p{L}\p{N}]+/u, '')),
      emphasis: pickEmphasis(narration),
      kicker: index === 0 ? 'Shiney Brain Academy' : '',
      animationMode: animation !== 'auto' ? animation : modes[index % modes.length],
      durationSeconds: Number(durationSeconds.toFixed(3)),
    };
  });
  // Optionally merge/trim toward the requested scene budget while keeping every
  // scene meaningful (short scenes merge with their neighbour).
  if (sceneBudget && scenes.length > sceneBudget) {
    const merged = [];
    for (const scene of scenes) {
      const last = merged[merged.length - 1];
      if (last && merged.length >= sceneBudget && last.text.length + scene.text.length <= MAX_SCENE_TEXT_WORDS * 2 + 4) {
        last.narration += ' ' + scene.narration;
        last.text = titleCaseWordList(last.narration);
        last.durationSeconds = Number((last.durationSeconds + scene.durationSeconds).toFixed(3));
      } else {
        merged.push({ ...scene, index: merged.length });
      }
    }
    return merged.map((scene, index) => ({ ...scene, id: `scene-${index + 1}` }));
  }
  return scenes;
}

export async function planTextAnimationVideo({
  inputMode = 'topic',
  text,
  targetDurationSeconds = 30,
  animation = 'auto',
  audience = null,
  script = null,
} = {}) {
  if (!TEXT_ANIMATION_INPUT_MODES.includes(inputMode)) {
    throw new Error(`Input mode must be one of: ${TEXT_ANIMATION_INPUT_MODES.join(', ')}.`);
  }
  const trimmed = String(text || '').trim();
  if (!trimmed && !script) throw new Error('A topic, message or script is required.');
  const target = Math.max(15, Math.min(600, Number(targetDurationSeconds) || 30));

  let narration = String(script || '').trim();
  let usedAI = false;
  let llmError = null;
  let objective;
  let resolvedAudience = audience || 'Nigerian secondary school students';

  if (inputMode === 'script') {
    if (!narration) narration = trimmed;
    objective = 'Deliver the supplied script as kinetic typography.';
  } else if (narration.length > 40) {
    objective = `Deliver the supplied ${inputMode} as kinetic typography.`;
  } else {
    objective = inputMode === 'message'
      ? 'Turn the core message into a motivating kinetic-typography reel.'
      : `Teach "${trimmed.slice(0, 80)}" as a fast, memorable kinetic-typography lesson.`;
    try {
      narration = await generateScriptWithAI({ inputMode, text: trimmed, targetDurationSeconds: target, audience: resolvedAudience });
      usedAI = true;
    } catch (error) {
      llmError = error.message;
      narration = fallbackScript({ inputMode, text: trimmed, targetDurationSeconds: target });
    }
  }

  const sceneBudget = Math.max(4, Math.min(MAX_SCENES, Math.round(target / 4)));
  const scenes = deriveScenesFromScript(narration, { animation, sceneBudget });
  const totalSeconds = scenes.reduce((sum, scene) => sum + scene.durationSeconds, 0);

  return {
    inputMode,
    topic: trimmed.slice(0, 180) || narration.slice(0, 60),
    objective,
    audience: resolvedAudience,
    script: narration,
    usedAI,
    llmError,
    animation,
    scenes,
    estimatedTotalSeconds: Number(totalSeconds.toFixed(2)),
    targetDurationSeconds: target,
  };
}

// Caption word timings for a scene's narration (shared with the worker).
export function narrationWordsForScene(scene) {
  return wordsFor(scene.narration, scene.durationSeconds);
}
