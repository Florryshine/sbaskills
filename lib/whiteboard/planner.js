// lib/whiteboard/planner.js
//
// Server-side Whiteboard script planner. The worker runs this multi-provider
// generation and review path outside the time-limited Next.js request.

import { buildPlannerPrompt } from '../../whiteboard-engine/src/script/planner-prompt';
import { parseScript } from '../../whiteboard-engine/src/script/parser';
import { collectVisualSyncPoints, getSyncCoverageIssue } from './syncValidation.mjs';
import { repairWhiteboardSyncs } from './syncRecovery.mjs';
import { repairWhiteboardStructure } from './structureRecovery.mjs';
import { normalizeWhiteboardDsl } from '../../whiteboard-engine/src/script/normalize';
import { generateWithFallback } from '../llmFallbackChain';
import { parseJsonFromText } from '../robustJsonParse';

export function inspectWhiteboardScript(script, targetDurationSeconds = 120) {
  if (typeof script !== 'string' || !script.trim()) return { parsed: null, issue: 'script is missing or empty' };
  if (!/^\s*@title\b/im.test(script)) return { parsed: null, issue: 'DSL is missing the required @title header' };
  if (!/^\s*@subject\b/im.test(script)) return { parsed: null, issue: 'DSL is missing the required @subject header' };
  if (!/^\s*scene\s+/im.test(script)) return { parsed: null, issue: 'DSL contains no scene blocks' };

  const recovered = normalizeWhiteboardDsl(script);
  script = recovered.script;
  let parsed;
  try {
    parsed = parseScript(script);
  } catch (error) {
    return { parsed: null, issue: `DSL parser rejected the script: ${error.message}` };
  }

  const target = Math.max(30, Number(targetDurationSeconds) || 120);
  const minScenes = Math.max(4, Math.floor(target / 30));
  const maxScenes = Math.min(24, Math.max(minScenes, Math.ceil(target / 15)));
  if (parsed.scenes.length < minScenes || parsed.scenes.length > maxScenes) {
    return { parsed: null, issue: `duration requires ${minScenes}–${maxScenes} scenes, but script has ${parsed.scenes.length}` };
  }
  if (parsed.scenes[0].layout !== 'title') return { parsed: null, issue: 'first scene must use the title layout' };
  if (parsed.scenes[parsed.scenes.length - 1].layout !== 'summary') {
    return { parsed: null, issue: 'final scene must use the summary layout' };
  }

  for (let index = 0; index < parsed.scenes.length; index++) {
    const scene = parsed.scenes[index];
    if (!scene.narration?.trim()) return { parsed: null, issue: `scene ${index + 1} is missing narration` };
    const narrationWords = scene.narration.trim().split(/\s+/).filter(Boolean);
    const words = narrationWords.length;
    // Only visuals with a resolvable sync reference count as planned visual
    // beats. The parser may add an unsynchronised narration-text safety net;
    // that fallback must never make an incomplete AI plan pass validation.
    const { syncedVisuals, syncPoints } = collectVisualSyncPoints(scene.elements, narrationWords);
    const requiredBeats = Math.max(1, Math.ceil(words / 8));
    if (syncedVisuals.length < requiredBeats) {
      return { parsed: null, issue: `scene ${index + 1} has ${syncedVisuals.length} valid synchronized visual beats; needs at least ${requiredBeats} for ${words} narration words` };
    }
    if (words > 25 && !syncedVisuals.some(({ element }) => ['illustration', 'equation', 'arrow'].includes(element.type))) {
      return { parsed: null, issue: `scene ${index + 1} needs at least one synchronized diagram, illustration, equation or arrow` };
    }
    if (syncPoints.length < requiredBeats) {
      return { parsed: null, issue: `scene ${index + 1} has only ${syncPoints.length} distinct valid spoken sync points; needs ${requiredBeats}` };
    }
    const coverageIssue = getSyncCoverageIssue(syncPoints, words);
    if (coverageIssue?.type === 'leading-gap') {
      return { parsed: null, issue: `scene ${index + 1} leaves the opening ${coverageIssue.gap} narration words without a drawing or writing action; the first visual must begin within ${coverageIssue.maxGap} words` };
    }
    if (coverageIssue?.type === 'trailing-gap') {
      return { parsed: null, issue: `scene ${index + 1} leaves the final ${coverageIssue.gap} narration words visually idle; the last visual must begin within ${coverageIssue.maxGap} words of the ending` };
    }
    if (coverageIssue?.type === 'gap') {
      return { parsed: null, issue: `scene ${index + 1} has a ${coverageIssue.gap}-word gap with no new visual action; maximum is ${coverageIssue.maxGap} words (about 3.2 seconds)` };
    }
  }

  const externalImageRequests = parsed.scenes.flatMap((scene) => scene.elements)
    .filter((el) => el.type === 'illustration' && el.image && !/^legacy\./i.test(el.image))
    .map((el) => el.image.trim().toLowerCase())
    .filter(Boolean);
  const distinctExternalImages = new Set(externalImageRequests);
  const minExternalImages = parsed.subject === 'mathematics' ? 0 : target >= 180 ? 2 : target >= 90 ? 1 : 0;
  if (distinctExternalImages.size < minExternalImages) {
    return { parsed: null, issue: `this ${target}s ${parsed.subject} explainer needs at least ${minExternalImages} distinct external reference image request(s), found ${distinctExternalImages.size}` };
  }

  return { parsed, issue: null };
}

function parseAndValidateScript(script, targetDurationSeconds = 120) {
  return inspectWhiteboardScript(script, targetDurationSeconds).parsed;
}

function scriptOutput(text) {
  const parsed = parseJsonFromText(text, 'object');
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;

  // Some providers double-escape newlines inside the JSON string. JSON parsing
  // then leaves literal "\\n" sequences in the DSL, which the line parser
  // cannot interpret as separate directives. Normalize both forms here.
  if (typeof parsed.script === 'string') {
    parsed.script = parsed.script
      .replace(/\r\n?/g, '\n')
      .replace(/\\n/g, '\n');
    const recovered = normalizeWhiteboardDsl(parsed.script);
    parsed.script = recovered.script;
    if (recovered.repairs.length) {
      console.warn('[whiteboard-planner] recovered DSL formatting:', JSON.stringify(recovered.repairs));
    }
  }
  return parsed;
}

async function generateDsl(prompt, label, targetDurationSeconds = 120, context = {}) {
  const recover = (source) => {
    const timed = repairWhiteboardSyncs(source);
    const structural = repairWhiteboardStructure(timed, {
      topic: context.topic,
      subject: context.subject,
      targetDurationSeconds,
    });
    if (structural.repairs.length) {
      console.log('[whiteboard-planner] structural recovery applied to ' + label + ':', JSON.stringify(structural.repairs));
    }
    if (structural.unresolved.length) {
      console.warn('[whiteboard-planner] structural recovery could not safely resolve all issues:', structural.unresolved.join(' | '));
    }
    return repairWhiteboardSyncs(structural.script);
  };
  const validate = (obj) => typeof obj?.script === 'string' && !!parseAndValidateScript(recover(obj.script), targetDurationSeconds);
  validate.describe = (obj) => {
    if (typeof obj?.script !== 'string' || !obj.script.trim()) {
      return 'required field "script" is missing or is not a non-empty string; return {"script":"<complete DSL>"}';
    }
    return inspectWhiteboardScript(recover(obj.script), targetDurationSeconds).issue || 'Whiteboard DSL quality validation failed';
  };
  const { result, usedProvider, errors } = await generateWithFallback(
    prompt + '\n\nReturn exactly one strict JSON object with this shape: {"script":"<complete DSL script>"} . The script value must contain the full DSL, with newlines escaped as \\n. Do not return segments, social captions, metadata, or any other schema.',
    scriptOutput,
    validate,
    8192,
  );
  if (!result?.script) {
    const detail = errors?.length ? ' ' + errors.slice(-3).join(' | ') : '';
    throw new Error(label + ' did not return a parseable Whiteboard DSL script with duration-appropriate scene count and visual beats.' + detail);
  }
  const recovered = recover(result.script);
  if (recovered !== result.script) console.log('[whiteboard-planner] deterministic sync/structure recovery applied to ' + label);
  console.log('[whiteboard-planner] ' + label + ' generated via ' + (usedProvider || 'provider fallback'));
  return recovered;
}

function buildReviewPrompt(topic, subject, draft, knowledgeContext, targetDurationSeconds = 120) {
  return [
    'You are an independent senior editor reviewing a whiteboard explainer script before animation.',
    'Your task is to improve the explanation, not to change the video format or invent new content.',
    'TOPIC: ' + topic,
    'TARGET VIDEO DURATION: approximately ' + targetDurationSeconds + ' seconds. Preserve enough narration and scenes to meet this target.',
    'SUBJECT: ' + subject,
    knowledgeContext ? 'FACTUAL SOURCE CONTEXT:\n' + knowledgeContext.slice(0, 10000) : 'No external source context was supplied. Do not introduce new facts or current statistics.',
    '',
    'REVIEW THE SCRIPT FOR:',
    '1. Opening: Does it create a clear reason to keep watching without a generic greeting?',
    '2. Explanation: Is there one central question or idea, developed in a logical sequence?',
    '3. Clarity: Are technical terms explained before they are relied upon? Are examples concrete and useful?',
    '4. Substance: Does each scene add understanding, or are there repeated facts, filler or abrupt jumps?',
    '5. Accuracy: Are claims, numbers, formulas, causal links and definitions sound? Do not add unsupported facts.',
    '6. Visual logic: Does each drawing, label, equation, arrow or image genuinely support the narration? Remove forced or decorative visuals. Add a visual only when it improves understanding.',
    '7. Whiteboard suitability: The output must remain a progressive visual explanation using the existing DSL, not a drama, slideshow or character skit.',
    '8. Ending: Does the final scene answer the opening question and deliver a useful takeaway?',
    '',
    'REVISION RULES:',
    '- Preserve the topic, subject, useful facts and all valid DSL directives.',
    '- Improve weak wording, transitions, order, examples and visual choices where needed.',
    '- Do not add statistics, sources, quotations, dates or technical claims that are not supported.',
    '- Do not force irrelevant images or characters into scenes. Preserve the continuous-action contract: keep enough distinct synchronized actions for one fresh board action every 6–8 narration words, with no long visually idle gaps. Add missing actions only when they directly teach the narrated point.',
    '- Keep the duration-appropriate scene count specified in the brief, with the first layout title and final layout summary. Split long explanations into shorter scenes rather than compressing them.',
    '- Every scene must retain one narration: line. All sync phrases must still occur verbatim in their scene narration.',
    '- Use only supported DSL directives. Preserve the illustration ids already present in the draft; do not introduce new draw ids.',
    '- Keep narration natural and suitable for clear Nigerian English; never pidgin.',
    '- Do not shorten the script just to make it concise. Preserve useful explanatory depth.',
    '- Return the COMPLETE revised script in JSON only: {"script":"<complete DSL script>"}.',
    '',
    'SCRIPT TO REVIEW:',
    draft,
  ].join('\n');
}

/**
 * Generate a complete explainer, parse it against the real DSL, then run one
 * independent editorial pass. If review is unavailable or returns invalid
 * DSL, keep the valid first draft rather than failing a usable job.
 */
export async function generateScriptWithAI(topic, subject, feedback = '', knowledgeContext = '', targetDurationSeconds = 120) {
  const prompt = buildPlannerPrompt(topic, subject, knowledgeContext, targetDurationSeconds) +
    (feedback ? '\n\nGENERATION FEEDBACK:\n' + feedback : '');

  const recoveryContext = { topic, subject };
  const draft = await generateDsl(prompt, 'first draft', targetDurationSeconds, recoveryContext);
  const draftParsed = parseAndValidateScript(draft, targetDurationSeconds);
  if (!draftParsed) throw new Error('The first draft failed Whiteboard DSL quality checks.');

  try {
    const reviewed = await generateDsl(
      buildReviewPrompt(topic, subject, draft, knowledgeContext, targetDurationSeconds),
      'editorial review',
      targetDurationSeconds,
      recoveryContext,
    );
    const reviewedParsed = parseAndValidateScript(reviewed, targetDurationSeconds);
    if (reviewedParsed) {
      console.log('[whiteboard-planner] editorial review accepted (' + reviewedParsed.scenes.length + ' scenes)');
      return reviewed;
    }
    console.warn('[whiteboard-planner] editorial review returned invalid structure; retaining validated first draft');
  } catch (error) {
    console.warn('[whiteboard-planner] editorial review unavailable; retaining validated first draft:', error.message);
  }

  return draft;
}
