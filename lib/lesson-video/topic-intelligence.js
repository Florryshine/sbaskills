// lib/lesson-video/topic-intelligence.js
//
// Lesson Video Engine — module A: Topic Intelligence.
//
// Turns a bare topic ("How does the human heart pump blood?") into a
// structured TopicModel the storyteller and scene planner can teach from:
// what the topic means, what the learner must understand, verified facts
// (with sources), the right teaching order, examples, curiosity
// questions, the classic misconception to confront, and hints about which
// visual approach each concept needs.
//
// Two paths:
//   1. Knowledge Asset supplied → deterministic extraction (no LLM call);
//      knowledge_assets already stores key_concepts, facts, examples,
//      common_mistakes from the content-engine deep-research step.
//   2. No asset → one validated LLM call through the shared fallback
//      chain (same provider chain every other engine uses), with a
//      z-ai CLI fallback for sandbox/dev, mirroring
//      lib/visual-learning/planner.js.
//
// Factual integrity rules (inherited from the repo's teaching engines):
// never invent figures; stats require a named source; prefer textbook
// certainty over dramatic claims.

import { generateWithFallback } from '../llmFallbackChain.js';
import { parseJsonFromText } from '../robustJsonParse.js';
import { spawnSync } from 'node:child_process';

const str = (v, max, fallback = '') => (typeof v === 'string' ? v.slice(0, max) : fallback);
const listOf = (v, max, maxLen = 40) =>
  (Array.isArray(v) ? v : []).slice(0, max).map((x) => str(x && typeof x === 'object' ? x.text || x.label || x.concept : x, maxLen)).filter(Boolean);

export const SUBJECT_DOMAINS = [
  'science', 'biology', 'chemistry', 'physics', 'mathematics', 'technology',
  'history', 'geography', 'economics', 'general-knowledge', 'practical',
];

export function emptyTopicModel(topic, subject = 'general-knowledge') {
  return {
    topic: str(topic, 200),
    subject,
    bigIdea: '',
    learnerOutcome: '',
    concepts: [],
    facts: [],
    examples: [],
    questions: [],
    misconceptions: [],
    visualHints: {},
    source: 'none',
  };
}

export function topicModelFromKnowledgeAsset(ka) {
  // knowledge_assets columns (content-engine deep research):
  // summary, key_concepts, definitions, examples, facts, common_mistakes.
  const k = ka && typeof ka === 'object' ? ka : {};
  return {
    topic: str(k.keyword || k.title, 200),
    subject: str(k.subject, 40, 'general-knowledge'),
    bigIdea: str(k.summary, 400),
    learnerOutcome: '',
    concepts: listOf(k.key_concepts, 12, 160),
    facts: listOf(k.facts, 12, 240),
    examples: listOf(k.examples, 8, 200),
    questions: [],
    misconceptions: listOf(k.common_mistakes, 6, 200),
    visualHints: {},
    source: str(k.source, 40, 'knowledge_asset'),
  };
}

export function buildTopicIntelligencePrompt({ topic, subject, audience, durationSeconds }, feedback = '') {
  const wordBudget = Math.round((Number(durationSeconds || 120) / 60) * 150);
  return `You are the topic-intelligence researcher for an educational video engine. Research and structure this topic for a ${audience} lesson of about ${Math.round(Number(durationSeconds || 120))} seconds (~${wordBudget} spoken words).

Topic: ${topic}
Subject hint: ${subject || 'infer it'}

Return ONLY this JSON:
{
 "subject":"one of ${SUBJECT_DOMAINS.join('|')}",
 "bigIdea":"2-3 sentence essence: what this topic really is and why it matters",
 "learnerOutcome":"By the end, the learner can ...",
 "concepts":[{"name":"short name","explanation":"1-2 sentences: what it is and how it works","order":1,"visualApproach":"diagram|process|compare|equation|character|stat|map|statement"}],
 "facts":[{"text":"a specific, verifiable fact","source":"named source or textbook field"}],
 "examples":["concrete real-world example ..."],
 "questions":["curiosity-raising question ..."],
 "misconceptions":["common wrong belief + the correction ..."]
}

RESEARCH RULES:
- Order concepts as the best teaching sequence: start from what the learner already knows; each concept builds on the previous.
- Facts must be established textbook knowledge. Every fact needs a real named source (e.g. "Britannica", "NCERT Biology", "Campbell Biology"). If you cannot name one, drop the fact.
- Never invent statistics, dates, quotations or studies. Precision beats drama.
- Identify exactly one dominant misconception for this topic if a famous one exists.
- visualApproach: pick per concept how it is best SEEN — a labelled diagram, a step-by-step process, a side-by-side comparison, an equation build, an animated character demonstration, a number, a map/timeline, or a plain bold statement.
- 3-8 concepts, 2-6 facts, 1-3 examples, 1-3 questions, 0-2 misconceptions.
${feedback ? `\nFix these problems from the previous attempt:\n${feedback}` : ''}`;
}

export function validateTopicModel(model) {
  const problems = [];
  if (!model || typeof model !== 'object') return ['TopicModel: not an object.'];
  if (!str(model.bigIdea, 400).trim()) problems.push('bigIdea is required.');
  if (!Array.isArray(model.concepts) || model.concepts.length < 2) {
    problems.push('At least 2 ordered concepts are required.');
  } else {
    model.concepts.forEach((c, i) => {
      if (!c || !str(c.name, 80).trim()) problems.push(`Concept ${i + 1}: name required.`);
      if (!str(c.explanation, 400).trim()) problems.push(`Concept ${i + 1}: explanation required.`);
    });
  }
  if (Array.isArray(model.facts)) {
    model.facts.forEach((f, i) => {
      if (f && !str(f.source, 80).trim()) problems.push(`Fact ${i + 1}: a named source is required (or drop the fact).`);
    });
  }
  return problems;
}

export function normalizeTopicModel(raw, { topic, subject }) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const concepts = (Array.isArray(src.concepts) ? src.concepts : []).slice(0, 12).map((c, i) => {
    const o = c && typeof c === 'object' ? c : {};
    const approaches = ['diagram', 'process', 'compare', 'equation', 'character', 'stat', 'map', 'statement'];
    return {
      name: str(o.name, 80, `Concept ${i + 1}`),
      explanation: str(o.explanation, 600),
      order: Number.isFinite(Number(o.order)) ? Number(o.order) : i + 1,
      visualApproach: approaches.includes(o.visualApproach) ? o.visualApproach : 'statement',
    };
  });
  const facts = (Array.isArray(src.facts) ? src.facts : []).slice(0, 12).map((f, i) => {
    const o = f && typeof f === 'object' ? f : {};
    return { text: str(o.text, 400), source: str(o.source, 80, 'textbook') };
  }).filter((f) => f.text);
  return {
    topic: str(src.topic || topic, 200),
    subject: SUBJECT_DOMAINS.includes(src.subject) ? src.subject : (subject || 'general-knowledge'),
    bigIdea: str(src.bigIdea, 600),
    learnerOutcome: str(src.learnerOutcome, 300),
    concepts,
    facts,
    examples: listOf(src.examples, 8, 300),
    questions: listOf(src.questions, 4, 200),
    misconceptions: listOf(src.misconceptions, 4, 300),
    visualHints: {},
    source: 'llm',
  };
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

/**
 * Research path 2 (no knowledge asset): one validated LLM call.
 * Returns { model, provider, fallback } — never throws; a minimal
 * deterministic model is returned if every provider fails so the
 * scene planner can still produce a conservative lesson.
 */
export async function researchTopic(input, { maxAttempts = 2 } = {}) {
  const prompt = buildTopicIntelligencePrompt(input);
  let feedback = '';
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    try {
      const { result, usedProvider } = await generateWithFallback(
        prompt + (feedback ? `\n\nFix these validation problems:\n${feedback}` : ''),
        (text) => parseJsonFromText(text, 'object'),
        (obj) => (obj ? validateTopicModel(normalizeTopicModel(obj, input)).length === 0 : false),
        4096,
      );
      if (result) {
        const model = normalizeTopicModel(result, input);
        console.log(`[lesson-video/topic-intelligence] model via ${usedProvider} (attempt ${attempt + 1})`);
        return { model, provider: usedProvider, fallback: false };
      }
    } catch (e) {
      feedback = String(e.message || e).slice(0, 800);
      console.warn(`[lesson-video/topic-intelligence] attempt ${attempt + 1} failed: ${feedback}`);
    }
  }
  const zaiText = zaiChat(prompt);
  if (zaiText) {
    const parsed = parseJsonFromText(zaiText, 'object');
    if (parsed && validateTopicModel(normalizeTopicModel(parsed, input)).length === 0) {
      console.log('[lesson-video/topic-intelligence] model via z-ai CLI');
      return { model: normalizeTopicModel(parsed, input), provider: 'zai-cli', fallback: false };
    }
  }
  console.warn('[lesson-video/topic-intelligence] all providers unavailable — minimal deterministic model');
  const model = emptyTopicModel(input.topic, input.subject || 'general-knowledge');
  model.bigIdea = `A structured introduction to ${input.topic}.`;
  model.concepts = [
    { name: 'What it is', explanation: `Define ${input.topic} plainly.`, order: 1, visualApproach: 'statement' },
    { name: 'How it works', explanation: 'Walk through the mechanism step by step.', order: 2, visualApproach: 'process' },
    { name: 'Why it matters', explanation: 'Connect the idea to the learner\'s world.', order: 3, visualApproach: 'character' },
  ];
  return { model, provider: 'deterministic-minimal', fallback: true };
}
