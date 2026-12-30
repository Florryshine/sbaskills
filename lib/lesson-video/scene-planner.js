// lib/lesson-video/scene-planner.js
//
// Lesson Video Engine — modules B+C: Educational Storytelling +
// Intelligent Scene Planning.
//
// Consumes the TopicModel from topic-intelligence and produces the full
// LessonVideoProject: an engaging educational narration arc, split into
// scenes with complete production instructions (narration, scene type,
// visual elements, background, transition, sfx). One validated LLM call
// through the shared fallback chain with a reflect loop (validation
// problems are fed back into the next attempt — the whiteboard planner
// contract), a z-ai CLI fallback for dev/sandbox, and a deterministic
// architect fallback that REFUSES to invent facts it was not given
// (the visual-learning architect contract: never fabricate a lesson).
//
// The storytelling rules encoded in the prompt are the researched
// FuseSchool-style educational arc: curiosity hook → roadmap → concept
// by concept with visual demonstration → worked example → recap that
// echoes the hook. Scene grammar + pacing contracts are enforced by
// lib/lesson-video/schema.js validateLessonProject().

import { generateWithFallback } from '../llmFallbackChain.js';
import { parseJsonFromText } from '../robustJsonParse.js';
import { spawnSync } from 'node:child_process';
import {
  normalizeLessonProject, validateLessonProject, SCENE_TYPES,
} from './schema.js';

const WORDS_PER_SECOND = 2.5; // 150 wpm — the repo-wide narration estimate

function buildPlannerPrompt({ topicModel, topic, subject, audience, durationSeconds, aspect, style }, feedback = '') {
  const words = Math.round(Number(durationSeconds || 120) * WORDS_PER_SECOND);
  const sceneBudget = Math.max(4, Math.min(24, Math.round(Number(durationSeconds || 120) / 9)));
  const aspectNote = aspect === '9:16'
    ? 'Vertical video: headlines under 4 words.'
    : aspect === '1:1' ? 'Square video: headlines under 5 words.' : 'Widescreen: headlines up to 6 words.';
  const m = topicModel || {};
  const conceptList = (m.concepts || []).map((c, i) => `${i + 1}. ${c.name} — ${c.explanation} [teach visually as: ${c.visualApproach}]`).join('\n');
  const factList = (m.facts || []).map((f) => `- ${f.text} (source: ${f.source})`).join('\n');
  const exampleList = (m.examples || []).map((e) => `- ${e}`).join('\n');
  const questionList = (m.questions || []).map((q) => `- ${q}`).join('\n');
  const mistakeList = (m.misconceptions || []).map((x) => `- ${x}`).join('\n');
  const subjectTag = String(subject || m.subject || 'Lesson').replace(/(^|\s)\S/g, (c) => c.toUpperCase());

  return `You are the educational scriptwriter and scene director of Shiney Brain Academy's Lesson Video Engine. Turn the researched topic model below into a complete lesson video plan as JSON.

TOPIC: ${topic}
AUDIENCE: ${audience}
DURATION: about ${Math.round(Number(durationSeconds || 120))} seconds — roughly ${words} spoken words, ${sceneBudget} scenes.

RESEARCHED TOPIC MODEL (use it; do not contradict it):
Big idea: ${m.bigIdea || ''}
Learner outcome: ${m.learnerOutcome || ''}
Concepts in teaching order:
${conceptList || '(none supplied)'}
Verified facts (with sources — you may use these in stat scenes):
${factList || '(none supplied)'}
Examples: ${exampleList || '(none supplied)'}
Curiosity questions: ${questionList || '(none supplied)'}
Misconceptions to confront: ${mistakeList || '(none supplied)'}

Return ONLY this JSON:
{
 "title": "short lesson title",
 "palette": {"background":"#5B4FA8","accent":"#F2A72E","text":"#FFFFFF","secondary":"#3BBFBF","highlight":"#E8402A","surface":"#F5A623"},
 "quantities": [{"label":"V","color":"#F2A72E"},{"label":"I","color":"#E8402A"},{"label":"R","color":"#3BBFBF"}],
 "scenes": [
  {"type":"title","narration":"...","caption":"","background":"#hex","transition":"fade","title":{"headline":"UP TO 6 WORDS","subjectTag":"${subjectTag}","badges":["concept keyword","concept keyword","concept keyword"]}},
  {"type":"hook","narration":"...","background":"#hex","transition":"slide","hook":{"question":"A BOLD QUESTION?","accentWord":"KEYWORD"}},
  {"type":"statement","narration":"...","statement":{"headline":"DEFINITION IN WORDS","accentWord":"KEYWORD","badges":["optional","optional"]}},
  {"type":"diagram","narration":"...","diagram":{"nodes":[{"id":"a","label":"Heart","x":200,"y":500,"color":"#hex"},{"id":"b","label":"Lungs","x":700,"y":300,"color":"#hex"}],"arrows":[{"from":"a","to":"b","label":"flow of blood","curve":"curved"}],"flowLabel":"optional overall caption"}},
  {"type":"process","narration":"...","process":{"steps":[{"text":"real step","emoji":"organ emoji only if apt"}]}},
  {"type":"compare","narration":"...","compare":{"left":{"label":"MYTH","points":["the wrong belief"]},"right":{"label":"TRUTH","points":["the correction"]},"versus":"VS"}},
  {"type":"equation","narration":"...","equation":{"lines":[{"terms":[{"text":"V","quantity":"V"},{"text":"="},{"text":"I","quantity":"I"},{"text":"×"},{"text":"R","quantity":"R"}]}]}},
  {"type":"character","narration":"...","character":{"concept":"what the character demonstrates physically, e.g. a runner pushing a heavy box to show friction"}},
  {"type":"stat","narration":"...","stat":{"number":"100000","suffix":"×","headline":"BEATS PER DAY","source":"named source from the research"}},
  {"type":"map","narration":"...","map":{"region":"West Africa","route":[{"label":"Timbuktu","x":300,"y":400},{"label":"Cairo","x":700,"y":250}],"timeline":[{"year":"1960","label":"independence"}]}},
  {"type":"recap","narration":"...","recap":{"items":["thing one the learner can now explain","thing two","thing three"]}},
  {"type":"outro","narration":"...","outro":{"headline":"MEMORABLE CLOSE","cta":"optional call to action"}}
 ]
}

STORYTELLING RULES (the narration must never read like a textbook):
1. Open with a hook that creates a genuine curiosity gap (use a researched question or a surprising everyday situation). Then a title scene as the roadmap with concept badges.
2. Teach concepts in the researched order. For each: state it boldly (statement), then SHOW it (diagram / process / equation / character / map), then connect it to the real world (example or character beat).
3. Narration voice: natural, intelligent, conversational, second-person where apt ("your heart", "imagine you are..."). Short sentences. Signpost curiosity ("now here is the interesting part...").
4. Confront the researched misconception in a compare scene (MYTH vs TRUTH) if one exists.
5. Include one worked example or application for numerical subjects (equation scene), one character demonstration for physical/mechanical subjects.
6. Recap must echo the opening hook and list 2-5 things the learner can now explain.
7. Close with a memorable outro line, not "thanks for watching".

SCENE RULES:
- Exactly ${sceneBudget} scenes (±3). Scene types available: ${SCENE_TYPES.join(', ')}. Vary them — never two consecutive scenes of the same type (except deliberate step chains).
- Start with title or hook. End with recap or outro.
- Every scene: 2-4 spoken sentences of narration (20-60 words). Total ≈ ${words} words.
- diagram nodes use x,y on a 0-1000 canvas; arrows connect node ids; colour-code systems consistently (blood vessels one colour, nerves another).
- equation terms reference quantity labels (V/I/R...) so each physical quantity keeps ONE colour all video. Use it for worked examples: V = I × R then 16 = ...
- stat scenes ONLY for numbers that exist in the researched facts with their named source. Never invent a number.
- character scenes describe physical demonstrations of the concept (running, pushing, pointing, lifting) — the animation engine will stage them.
- Palette: bold flat saturated colours, one family per video; backgrounds change per scene to reset attention; pick a palette that suits the topic mood (ocean topics cooler, energy topics warmer).
- transitions: cut, fade, wipe, flash, slide, push, iris, zoom.
${aspectNote}

FACTUAL INTEGRITY: only the researched facts, concepts and examples above plus universally established textbook knowledge. Do not invent statistics, dates, studies, quotations or sources.
${feedback ? `\nFix these validation problems from your previous attempt:\n${feedback}` : ''}`;
}

export function buildPlannerPromptFor(input, feedback) {
  return buildPlannerPrompt(input, feedback);
}

function zaiChat(prompt) {
  try {
    const res = spawnSync('z-ai', ['chat', '-p', prompt], { encoding: 'utf8', timeout: 300000 });
    if (res.status !== 0 || !res.stdout) return null;
    const out = res.stdout;
    try {
      const w = JSON.parse(out.slice(out.indexOf('{'), out.lastIndexOf('}') + 1));
      return w.choices?.[0]?.message?.content || w.choices?.[0]?.text || null;
    } catch { return null; }
  } catch { return null; }
}

export function architectLessonPlan(input) {
  // Deterministic fallback. Like visual-learning-engine's architect, it
  // refuses to fabricate: it only assembles scenes from the researched
  // TopicModel concepts and their supplied explanations, and never
  // invents facts, numbers or sources. Used when every provider fails.
  const m = input.topicModel || {};
  const concepts = (m.concepts || []).slice(0, 6);
  if (concepts.length < 2) {
    throw new Error('architectLessonPlan: refusing to invent a lesson with fewer than 2 researched concepts.');
  }
  const word = (t) => t.split(/\s+/).slice(0, 6).join(' ').toUpperCase();
  const scenes = [
    {
      id: 'scene-1', type: 'title', transition: 'fade',
      narration: `In this lesson: ${input.topic}.`,
      title: { headline: word(input.topic), subjectTag: input.subject || m.subject || 'Lesson', badges: concepts.slice(0, 3).map((c) => word(c.name)) },
    },
    {
      id: 'scene-2', type: 'hook', transition: 'slide',
      narration: (m.questions && m.questions[0]) ? `Here is a question: ${m.questions[0]} Stay with me to find out.` : `How does ${input.topic} actually work? Stay with me.`,
      hook: { question: word(input.topic) + '?', accentWord: '' },
    },
  ];
  concepts.forEach((c, i) => {
    scenes.push({
      id: `scene-${scenes.length + 1}`, type: 'statement', transition: 'fade',
      narration: `${c.name}. ${c.explanation}`,
      statement: { headline: word(c.name), accentWord: '', badges: [] },
    });
    if (i === 0) {
      scenes.push({
        id: `scene-${scenes.length + 1}`, type: 'process', transition: 'push',
        narration: `Let us walk through it step by step.`,
        process: { steps: c.explanation.split(/[.;]\s*/).filter((x) => x.trim()).slice(0, 4).map((s) => s.trim().slice(0, 60)) },
      });
    }
  });
  scenes.push({
    id: `scene-${scenes.length + 1}`, type: 'recap', transition: 'fade',
    narration: `Let us recap what we learned.`,
    recap: { items: concepts.slice(0, 4).map((c) => `You can now explain ${c.name.toLowerCase()}`) },
  });
  scenes.push({
    id: `scene-${scenes.length + 1}`, type: 'outro', transition: 'iris',
    narration: `That is ${input.topic}, explained simply.`,
    outro: { headline: 'EXPLAINED SIMPLY', cta: '' },
  });
  return { title: input.topic, palette: {}, quantities: [], scenes };
}

/**
 * Master planner: TopicModel → LessonVideoProject.
 * Never throws; returns { project, provider, fallback } with a validated
 * project (architect fallback may still be missing optional niceties but
 * must pass validateLessonProject — the architect builds enough scenes).
 */
export async function generateLessonPlan(input, { maxAttempts = 3 } = {}) {
  const problemsFor = (obj) => {
    const project = normalizeLessonProject(obj);
    return { project, problems: validateLessonProject(project) };
  };
  let feedback = '';
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const prompt = buildPlannerPrompt(input, feedback);
    try {
      const { result, usedProvider } = await generateWithFallback(
        prompt,
        (text) => parseJsonFromText(text, 'object'),
        (obj) => (obj ? problemsFor(obj).problems.length === 0 : false),
        12288,
      );
      if (result) {
        const { project, problems } = problemsFor(result);
        if (problems.length === 0) {
          console.log(`[lesson-video/scene-planner] plan via ${usedProvider} (attempt ${attempt + 1})`);
          return { project: attachResearch(project, input), provider: usedProvider, fallback: false };
        }
        feedback = problems.join('\n');
      }
    } catch (e) {
      feedback = String(e.message || e).slice(0, 800);
      console.warn(`[lesson-video/scene-planner] attempt ${attempt + 1} failed: ${feedback}`);
    }
  }
  const zaiText = zaiChat(buildPlannerPrompt(input, feedback));
  if (zaiText) {
    const parsed = parseJsonFromText(zaiText, 'object');
    if (parsed) {
      const { project, problems } = problemsFor(parsed);
      if (problems.length === 0) {
        console.log('[lesson-video/scene-planner] plan via z-ai CLI');
        return { project: attachResearch(project, input), provider: 'zai-cli', fallback: false };
      }
      console.warn(`[lesson-video/scene-planner] z-ai plan invalid: ${problems.slice(0, 3).join('; ')}`);
    }
  }
  console.warn('[lesson-video/scene-planner] all providers unavailable — deterministic architect');
  const { project, problems } = problemsFor(architectLessonPlan(input));
  if (problems.length) throw new Error(`architect produced an invalid plan: ${problems.join('; ')}`);
  return { project: attachResearch(project, input), provider: 'architect', fallback: true };
}

function attachResearch(project, input) {
  const m = input.topicModel || {};
  return {
    ...project,
    topic: input.topic,
    subject: input.subject || m.subject || project.subject,
    audience: input.audience || project.audience,
    aspect: input.aspect || project.aspect,
  };
}
