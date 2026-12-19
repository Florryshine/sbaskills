import { generateWithFallback } from '../llmFallbackChain.js';
import { parseJsonFromText } from '../robustJsonParse.js';
import {
  estimateNarrationDuration,
  validateZachGenerationRequest,
  validateZachScenePlan,
  normalizeZachScenePlanOutput,
} from './scene-contract.mjs';

const SCRIPT_KEYS = ['title', 'hook', 'narration', 'beats', 'factualNotes'];

export function validateZachScript(value, requestedDurationSeconds, speechRateWpm = 150) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new TypeError('Generated script must be a JSON object.');
  for (const key of SCRIPT_KEYS) {
    if (!(key in value)) throw new TypeError(`Generated script is missing ${key}.`);
  }
  for (const key of ['title', 'hook', 'narration']) {
    if (typeof value[key] !== 'string' || !value[key].trim()) throw new TypeError(`Generated script ${key} is required.`);
  }
  if (value.title.length > 160 || value.hook.length > 1200 || value.narration.length > 24000) {
    throw new TypeError('Generated script exceeds the allowed text length.');
  }
  if (!Array.isArray(value.beats) || value.beats.length < 2 || value.beats.length > 40) {
    throw new TypeError('Generated script must contain between 2 and 40 visual beats.');
  }
  for (const [index, beat] of value.beats.entries()) {
    if (!beat || typeof beat.id !== 'string' || !beat.id.trim() || typeof beat.narration !== 'string' || !beat.narration.trim() || typeof beat.visualIntent !== 'string' || !beat.visualIntent.trim()) {
      throw new TypeError(`Generated script beat ${index + 1} needs an id, narration and visual intent.`);
    }
  }
  if (!Array.isArray(value.factualNotes)) throw new TypeError('Generated script factualNotes must be an array.');
  const estimatedDurationSeconds = estimateNarrationDuration(value.narration, speechRateWpm);
  if (estimatedDurationSeconds > requestedDurationSeconds * 1.2) {
    throw new RangeError(`Generated narration is longer than the requested duration (${Math.ceil(estimatedDurationSeconds)}s vs ${requestedDurationSeconds}s).`);
  }
  return Object.freeze({ ...value, estimatedDurationSeconds, wordCount: value.narration.trim().split(/\s+/u).length });
}

function scriptPrompt(request) {
  const modeInstructions = {
    topic: 'Interpret the supplied topic and develop the clearest explainer story.',
    question: 'Answer the supplied question directly, using a strong hook and a clear explanatory payoff.',
    story: 'Adapt the supplied story into a coherent visual 3D short while preserving its important events and character intent.',
    script: 'Treat the supplied text as the source script. Preserve its core meaning and factual claims; polish only for spoken clarity and timing.',
    explanation: 'Turn the supplied educational explanation into a compelling visual lesson without changing its factual meaning.',
  };
  const productionDirection = request.productionMode
    ? `Production type: ${request.productionType}. This is a directed visual production, not a generic explainer. For story, write a beat sheet of want, obstacle, escalation, reversal and final image; each beat must be an observable action, with dialogue assigned to characters. For science-space, biology-body, history-place, process-machine, data-economics or abstract, choose a visual structure appropriate to the subject rather than forcing a story arc.`
    : 'Use the established v1 explainer writing approach.';
  return `Create an original, factually responsible 3D cartoon narration for this ${request.inputMode}: ${request.topic}
${modeInstructions[request.inputMode]}
${productionDirection}\nAudience: ${request.audience}. Visual mood: ${request.visualStyle}. Requested maximum runtime: ${request.durationSeconds} seconds. Target voice rate: ${request.speechRateWpm} words/minute.
Return JSON only with exactly these fields: title (string), hook (string), narration (complete natural spoken script), beats (array of 2-40 objects with id, narration, visualIntent), factualNotes (array of factual caveats/sources-to-verify).
Narration must be engaging and coherent: hook, context/misconception, unexpected turn, progressive explanation, concrete visual examples, mechanism, conclusion. Do not invent scientific facts or unsupported numbers. Distinguish established facts from hypothetical assumptions. Write only as much narration as fits the requested runtime at the stated speech rate. Never pad or repeat content to hit a duration. Each beat narration must be a contiguous excerpt of the full narration and visualIntent must describe an action that can be shown in 3D.`;
}

function scenePrompt(request, script) {
  const version = request.productionMode ? 2 : 1;
  const v2Direction = request.productionMode ? `Production type: ${request.productionType}. Version 2 is a strict superset of v1. Set productionType on the plan. Asset names MUST be IDs from the SBA registry (ring-box, ring, wine-glass, dinner-plate, candle, serving-tray, spear, sword, spaceship, planet-earth, black-hole, galaxy, restaurant-table, dining-chair, human-heart, human-brain), or provide a bounded data-only recipe {parts:[{shape:'box'|'cylinder'|'sphere'|'curve'|'particles'|'text',position:[x,y,z],scale:[x,y,z]}]}. Never provide executable code or URLs. Use the topic's production type to choose the environment and visual language. Environment IDs include restaurant, kitchen, bedroom, office, street, space, cosmos, nebula and galaxy. Unknown items must remain explicit and must not be silently substituted with crates or roads.` : 'Keep the exact version 1 scene contract.';
  return `Convert this approved narration into a complete, deterministic Zach 3D scene plan.
${v2Direction}
Requested maximum duration: ${request.durationSeconds}s; use the shortest honest runtime needed for the narration, never pad. Global visual mood: ${request.visualStyle}. Aspect ratio: ${request.aspectRatio}; resolution: ${request.resolution}; frame rate: ${request.fps}.
Approved script JSON: ${JSON.stringify(script)}
Return JSON only using version ${version} with fields: version, title, durationSeconds, aspectRatio, fps, characters, assets, scenes${request.productionMode ? ', productionType' : ''}.
Default character voiceId to ${request.voiceId}; assign host_a or host_b differently only when a distinct character voice is narratively appropriate. Each character: {id, appearance:{gender,skinTone,hair,outfit,heightScale?,bodyType?,ageGroup?,hairColor?,outfitColor?}, voiceId:'host_a'|'host_b'}. Each scene may include speakerId naming exactly one of its participating characters; use that character's voiceId for the scene narration. Use one speaking character per scene and split dialogue into separate shots. skinTone must be one of light, medium, tan, dark, deep. hair must be one of short, long, braids, afro, curly, ponytail, bald. outfit must be one of vest, chainmail, plate, knight, archer, lab-coat, scrubs, suit, uniform, shirt, jacket. bodyType may be slender, average, athletic or stocky; ageGroup may be child, teen, adult or older-adult. Optional colours must be six-digit hex values. Each asset: {id,type:"prop"|"environment",asset}. Each scene: {id,start,end,narration,characters,speakerId?,environment,props,actions,camera:{position:[x,y,z],lookAt:[x,y,z],movement},lighting,effects,captions,soundEffects,transition}.
Actions are data only, never code. Supported action types: idle, walk, run, turn, look, point, wave, sit, stand, fall, jump, react, hold, pickup, throw, push, pull, defend, block, punch, kick, fight, talk, gesture, lift. Action shape: {characterId,type,targetId?,start,end}. Camera movement MUST be exactly one of: static, push-in, pull-back, orbit, pan-left, pan-right, handheld (do not use synonyms such as dolly, tracking, crane or zoom). Lighting MUST be exactly one of: daylight, studio, night, sunset, interior, dramatic. Transition MUST be exactly one of: cut, fade, whip, impact, match. Caption shape: {text,start,end}. Visual effects are data objects only: {type:'sparks'|'glow'|'impact-ripple',start,end,targetId?,position?,color?}; targetId must be a prop in the same scene. Sound effect cues are {type:'impact'|'whoosh'|'riser'|'tick'|'shimmer'|'pop'|'glitch'|'alarm',at,volume?,targetId?}; their audio is synthesized locally, never fetched from an external media API. Scenes must cover the complete plan duration without gaps or overlaps. Every character and asset reference must resolve. Use realistic, reusable asset keys, visually distinct character configurations, multiple meaningful shots, camera movement and interactions when the story calls for them. Do not invent additional dialogue: scene narration must preserve the approved script in order. Use the original Zach procedural human/props/environment vocabulary, not emoji, stick figures, slides or static portraits.`;
}

async function generateStructuredWithLLM(stage, prompt, validate) {
  const result = await generateWithFallback(prompt, parseJsonFromText, validate, 8192);
  if (!result?.result) {
    const detail = result?.errors?.slice(-4).join('; ') || 'No provider returned a valid response.';
    throw new Error(`Zach ${stage} generation failed: ${detail}`);
  }
  return result.result;
}

export async function generateZachPackage({ request: input, generateStructured = null, onStage = null }) {
  const request = validateZachGenerationRequest(input);
  const generate = generateStructured || (async (stage, prompt, validate) => generateStructuredWithLLM(stage, prompt, validate));
  if (typeof onStage === 'function') await onStage('generating_script');
  const validateScript = value => {
    try { validateZachScript(value, request.durationSeconds, request.speechRateWpm); return true; }
    catch { return false; }
  };
  validateScript.describe = value => {
    try { validateZachScript(value, request.durationSeconds, request.speechRateWpm); return 'valid'; }
    catch (error) { return error.message; }
  };
  const script = validateZachScript(
    await generate('script', scriptPrompt(request), validateScript),
    request.durationSeconds,
    request.speechRateWpm,
  );
  if (typeof onStage === 'function') await onStage('planning_scenes');
  const normalizeNarration = value => String(value).toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const validateScenePlan = value => {
    try {
      const validated = validateZachScenePlan(normalizeZachScenePlanOutput(value));
      const sceneNarration = validated.scenes.map(scene => scene.narration).join(' ');
      return validated.title === script.title
        && validated.aspectRatio === request.aspectRatio
        && validated.fps === request.fps
        && validated.durationSeconds <= request.durationSeconds * 1.2
        && (value.resolution === undefined || value.resolution === request.resolution)
        && normalizeNarration(sceneNarration) === normalizeNarration(script.narration);
    } catch { return false; }
  };
  validateScenePlan.describe = value => {
    try {
      const validated = validateZachScenePlan(value);
      const sceneNarration = validated.scenes.map(scene => scene.narration).join(' ');
      if (validated.title !== script.title) return 'Scene plan title must exactly match script title.';
      if (validated.aspectRatio !== request.aspectRatio || validated.fps !== request.fps) return 'Scene plan aspect ratio or FPS does not match the request.';
      if (validated.durationSeconds > request.durationSeconds * 1.2) return 'Scene plan exceeds requested maximum duration.';
      if (value.resolution !== undefined && value.resolution !== request.resolution) return 'Scene plan resolution does not match the request.';
      if (normalizeNarration(sceneNarration) !== normalizeNarration(script.narration)) return 'Scene narration must reproduce the complete approved script in the same order, without adding or omitting words.';
      return 'valid';
    } catch (error) { return error.message; }
  };
  const scenePlan = validateZachScenePlan({
    ...normalizeZachScenePlanOutput(await generate('scene-plan', scenePrompt(request, script), validateScenePlan)),
    resolution: request.resolution,
    visualStyle: request.visualStyle,
  });
  if (scenePlan.title !== script.title) throw new Error('Scene plan title must match the approved script title.');
  if (scenePlan.durationSeconds > request.durationSeconds * 1.2) throw new RangeError('Scene plan exceeds the requested maximum runtime.');
  if (scenePlan.aspectRatio !== request.aspectRatio || scenePlan.fps !== request.fps) {
    throw new Error('Scene plan video settings do not match the validated generation request.');
  }
  return Object.freeze({ request, script, scenePlan });
}
