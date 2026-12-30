// lib/lesson-video/pipeline.js
//
// Lesson Video Engine — the planning pipeline used by the worker.
//
//   topic (or knowledge asset)
//     → topic-intelligence (module A: research → TopicModel)
//     → scene-planner (modules B+C: storytelling → full scene plan)
//     → visual-selector (module D: executor per scene + whiteboard DSL)
//     → LessonVideoJobPlan (what the worker executes)
//
// Everything LLM runs HERE (in the worker, never inside the 60-second
// serverless function — the repo-wide contract). TTS narration and the
// measured timeline are handled by the worker after planning, because
// durations come from real audio, not estimates.

import { researchTopic, topicModelFromKnowledgeAsset, validateTopicModel } from './topic-intelligence';
import { generateLessonPlan, architectLessonPlan } from './scene-planner';
import { buildProductionManifest, selectExecutor, executorAllowList } from './visual-selector';
import { validateLessonProject, normalizeLessonProject } from './schema.js';

/**
 * Plan a complete lesson from a topic.
 * input: { topic, subject?, audience?, durationSeconds?, aspect?, style?,
 *          knowledgeAsset? (row), knowledgeAssetId? }
 * Returns { topicModel, project, manifest, providers } — never throws
 * for provider failures (deterministic fallbacks engage), but DOES throw
 * if even the architect cannot produce a valid plan (refuse-to-fabricate).
 */
export async function planLesson(input = {}) {
  const {
    topic, subject, audience = 'secondary school students',
    durationSeconds = 120, aspect = '16:9', style = 'explainer',
    knowledgeAsset = null,
  } = input;
  if (!topic && !knowledgeAsset) throw new Error('planLesson: topic or knowledgeAsset is required.');

  // --- Module A: topic intelligence -----------------------------------
  let topicModel;
  let researchProvider;
  if (knowledgeAsset && (knowledgeAsset.key_concepts || knowledgeAsset.facts || knowledgeAsset.summary)) {
    topicModel = topicModelFromKnowledgeAsset(knowledgeAsset);
    researchProvider = `knowledge_asset:${knowledgeAsset.source || 'manual'}`;
    const problems = validateTopicModel(topicModel);
    if (problems.length) {
      console.warn('[lesson-video/pipeline] knowledge asset incomplete, enriching via LLM');
      const researched = await researchTopic({ topic: topicModel.topic || topic, subject, audience, durationSeconds });
      topicModel = mergeTopicModels(topicModel, researched.model);
      researchProvider = `${researchProvider}+${researched.provider}`;
    }
  } else {
    const researched = await researchTopic({ topic, subject, audience, durationSeconds });
    topicModel = researched.model;
    researchProvider = researched.provider;
  }

  // --- Modules B+C: storytelling + scene planning ----------------------
  const planInput = { topicModel, topic, subject, audience, durationSeconds, aspect, style };
  let planned;
  try {
    planned = await generateLessonPlan(planInput);
  } catch (e) {
    // generateLessonPlan already tried its reflect loop + z-ai; the
    // architect path is the last resort and may refuse. Surface that.
    throw e;
  }
  const project = planned.project;
  const projectProblems = validateLessonProject(project);
  if (projectProblems.length) {
    // One architect retry with narration-only fallback before failing.
    console.warn(`[lesson-video/pipeline] plan invalid (${projectProblems.length} problems) — architect fallback`);
    const fallbackProject = normalizeLessonProject(architectLessonPlan(planInput));
    const fallbackProblems = validateLessonProject(fallbackProject);
    if (fallbackProblems.length) {
      throw new Error(`planLesson: even the architect cannot produce a valid plan: ${fallbackProblems.slice(0, 5).join('; ')}`);
    }
    return finish({ topicModel, project: fallbackProject, researchProvider, planProvider: 'architect-fallback' });
  }

  return finish({ topicModel, project, researchProvider, planProvider: planned.provider });
}

function finish({ topicModel, project, researchProvider, planProvider }) {
  const allow = executorAllowList();
  const manifest = buildProductionManifest(project, allow);
  return {
    topicModel,
    project,
    manifest,
    providers: { research: researchProvider, plan: planProvider },
  };
}

/**
 * Narrative duration estimate for the job row before TTS runs
 * (display only — final timeline always comes from measured audio).
 */
export function estimatePlanDurationSeconds(project) {
  const scenes = (project && project.scenes) || [];
  return scenes.reduce((sum, s) => sum + (Number(s.durationSeconds) || 8), 0);
}

function mergeTopicModels(a, b) {
  return {
    ...a,
    bigIdea: a.bigIdea || b.bigIdea,
    learnerOutcome: a.learnerOutcome || b.learnerOutcome,
    concepts: (a.concepts && a.concepts.length ? a.concepts : b.concepts || []),
    facts: [...(a.facts || []), ...(b.facts || [])].slice(0, 12),
    examples: [...(a.examples || []), ...(b.examples || [])].slice(0, 8),
    questions: [...(a.questions || []), ...(b.questions || [])].slice(0, 4),
    misconceptions: [...(a.misconceptions || []), ...(b.misconceptions || [])].slice(0, 4),
  };
}
