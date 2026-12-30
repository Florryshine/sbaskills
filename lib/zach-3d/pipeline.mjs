import { generateWithFallback } from '../llmFallbackChain.js';
import { parseJsonFromText } from '../robustJsonParse.js';
import {
  estimateNarrationDuration,
  validateZachGenerationRequest,
  validateZachScenePlan,
  normalizeZachScenePlanOutput,
} from './scene-contract.mjs';
import { realignSceneNarrationToScript } from './narration-split.mjs';
import { auditZachPlanVariety, repairZachPlanVariety } from './variety-audit.mjs';

const SCRIPT_KEYS = ['title', 'hook', 'narration', 'beats', 'factualNotes'];

export function validateZachScript(value, requestedDurationSeconds, speechRateWpm = 150, productionType = null) {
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
    // LLMs frequently number beat ids; accept numeric ids and stringify them.
    if (beat && typeof beat.id === 'number' && Number.isFinite(beat.id)) beat.id = String(beat.id);
    if (!beat || typeof beat.id !== 'string' || !beat.id.trim() || typeof beat.narration !== 'string' || !beat.narration.trim() || typeof beat.visualIntent !== 'string' || !beat.visualIntent.trim()) {
      throw new TypeError(`Generated script beat ${index + 1} needs a string id, narration and visual intent.`);
    }
  }
  if (productionType === 'story') {
    const requiredRoles = ['want','obstacle','escalation','reversal','final-image'];
    const roles = new Set(value.beats.map(beat => beat.role));
    const missing = requiredRoles.filter(role => !roles.has(role));
    if (missing.length) throw new TypeError('Story beat sheet is missing roles: ' + missing.join(', ') + '.');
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
    : '';
  return `Create an original, factually responsible 3D cartoon ${request.productionMode ? 'narration' : 'explainer narration'} for this ${request.inputMode}: ${request.topic}
${modeInstructions[request.inputMode]}${request.productionMode ? `\n${productionDirection}\n${request.productionType === 'story' ? 'Every story beat MUST include role: want, obstacle, escalation, reversal, or final-image. Include all five roles. Make every beat an observable action; dialogue is allowed but must be assigned to a character.' : ''}` : ''}
Audience: ${request.audience}. Visual mood: ${request.visualStyle}. Requested maximum runtime: ${request.durationSeconds} seconds. Target voice rate: ${request.speechRateWpm} words/minute.
HARD WORD BUDGET: the complete narration must be at most ${Math.floor(request.durationSeconds * request.speechRateWpm / 60 * 0.9)} words (that is 90% of the runtime at the target speech rate). Count your words before answering; for list topics, spend at most one short sentence per item. Going over this budget is a hard failure.
Return JSON only with exactly these fields: title (string), hook (string), narration (complete natural spoken script), beats (array of 2-40 objects with id, narration, visualIntent${request.productionMode && request.productionType === 'story' ? ', role' : ''}), factualNotes (array of factual caveats/sources-to-verify).
Narration must be engaging and coherent: hook, context/misconception, unexpected turn, progressive explanation, concrete visual examples, mechanism, conclusion. Do not invent scientific facts or unsupported numbers. Distinguish established facts from hypothetical assumptions. Write only as much narration as fits the requested runtime at the stated speech rate. Never pad or repeat content to hit a duration. Each beat narration must be a contiguous excerpt of the full narration and visualIntent must describe an action that can be shown in 3D.`;
}

function scenePrompt(request, script) {
  const version = request.productionMode ? 2 : 1;
  const v2Direction = request.productionMode ? `Production type: ${request.productionType}. Version 2 is a strict superset of v1. Set productionType on the plan. Asset names MUST be IDs from the SBA registry (ring-box, ring, wine-glass, dinner-plate, candle, serving-tray, spear, sword, spaceship, planet-earth, black-hole, galaxy, restaurant-table, dining-chair, human-heart, human-brain), or provide a bounded data-only recipe {parts:[{shape:'box'|'cylinder'|'sphere'|'curve'|'particles'|'text',position:[x,y,z],scale:[x,y,z]}]}. Never provide executable code or URLs. Use the topic's production type to choose the environment and visual language. Environment IDs include restaurant, kitchen, bedroom, office, street, space, cosmos, nebula and galaxy. Unknown items must remain explicit and must not be silently substituted with crates or roads.` : '';
  const dialogueDirection = request.productionMode ? `V2 scenes may contain multiple speakers in one scene using dialogue:[{characterId,text,emotion?}] in exact spoken order. Each line must belong to a participating character with its own voiceId. The concatenated dialogue text must exactly reproduce scene narration. Use dialogue for conversations rather than splitting every reply into a separate scene.` : '';
  return `Convert this approved narration into a complete, deterministic Zach 3D scene plan.
${request.productionMode ? v2Direction + '\n' : ''}Requested maximum duration: ${request.durationSeconds}s; use the shortest honest runtime needed for the narration, never pad. Global visual mood: ${request.visualStyle}. Aspect ratio: ${request.aspectRatio}; resolution: ${request.resolution}; frame rate: ${request.fps}.
Approved script JSON: ${JSON.stringify(script)}
Return JSON only using version ${version} with fields: version, title, durationSeconds, aspectRatio, fps, characters, assets, scenes${request.productionMode ? ', productionType' : ''}.
KEEP THE JSON COMPACT — the whole response must fit well within 4000 tokens: omit captions (they are rebuilt automatically), omit visual effects and soundEffects unless genuinely valuable, use short ids, keep 4-9 scenes even for list topics (group related items into one scene instead of one scene per item).
Default character voiceId to ${request.voiceId}; ${request.productionMode ? 'assign distinct host_a through host_f voices to speaking characters when possible and vary faceShape and bodyType across the cast.' : 'assign host_a or host_b differently only when a distinct character voice is narratively appropriate.'} Each character: {id, appearance:{gender,skinTone,hair,outfit,heightScale?,bodyType?,ageGroup?${request.productionMode ? ',faceShape?' : ''},hairColor?,outfitColor?}, voiceId:${request.productionMode ? "'host_a'|'host_b'|'host_c'|'host_d'|'host_e'|'host_f'" : "'host_a'|'host_b'"}}. Each scene may include speakerId naming exactly one of its participating characters; ${request.productionMode ? 'for v2 dialogue, each line names its own character and voice.' : "use that character's voiceId for the scene narration. Use one speaking character per scene and split dialogue into separate shots."} skinTone must be one of light, medium, tan, dark, deep. hair must be one of short, long, braids, afro, curly, ponytail, bald. outfit must be one of vest, chainmail, plate, knight, archer, lab-coat, scrubs, suit, uniform, shirt, jacket${request.productionMode ? ', dress, apron, chef-uniform' : ''}. bodyType may be slender, average, athletic or stocky; ageGroup may be child, teen, adult or older-adult${request.productionMode ? '; faceShape may be oval, round, angular, broad or long' : ''}. Optional colours must be six-digit hex values. Each asset: {id,type:"prop"|"environment",asset}. ${request.productionMode ? dialogueDirection + ' ' : ''}Each scene: {id,start,end,narration,characters,speakerId?,dialogue?,environment,props,actions,camera:{position:[x,y,z],lookAt:[x,y,z],movement,shot?},lighting,effects,captions,soundEffects,wardrobe?,transition}.
SEMANTIC VISUAL VARIETY IS MANDATORY. Every scene must show a genuinely different visual idea that illustrates its narration, never the same composition twice. Vary environment families between scenes when the story allows. Vary shot types, camera movement, lighting, character actions and props so the video feels directed, not looped.
Environments are named families with real set dressing; choose the family that matches the narration: classroom, laboratory, hospital, office, home, restaurant, library, gym, factory, farm, city-street, park, beach, museum, stage, space, underwater, outdoor. For scenes needing props, the prop vocabulary includes: car, table, chair (seatable), ball, book, laptop, smartphone, bed, microscope, test-tube, tree, door, globe, barbell, crate, sign, airplane, rocket, plus scientific props for educational topics: human-heart, human-brain, lungs, dna, cell, atom.
EVERY scene MUST contain 1-4 actions that illustrate its narration (never leave actions empty): give the speaking character a talk action spanning most of the scene, and stage at least one more meaningful action (gesture, point, walk, pickup, react...) for them or another participating character. Actions are the animation — a scene without actions renders as a frozen statue.
Actions are data only, never code. Supported action types: idle, walk, run, turn, look, point, wave, sit, stand, fall, jump, react, hold, pickup, throw, push, pull, defend, block, punch, kick, fight, talk, gesture, lift, dance, climb, crawl, listen, carry, drop, catch, open, close, hug, handshake, dodge, getup, laugh, cry, nod, shake-head, drink, read, write, type, phone, think, shrug, cheer, sneak, land. Action shape: {characterId,type,targetId?,start,end,heading?}. heading is degrees (-360..360; 0 faces the camera, 90 faces right, 180 away, -90 left) and steers walk/run/sneak/crawl/turn and aimed gestures; when omitted, targeted actions auto-aim at their target. Characters performing sit should target a chair prop so they sit on it.
camera.shot is optional and one of: wide, medium, close, extreme-close, low-angle, high-angle, over-shoulder, follow; when set, framing composes from the staged cast automatically and you may omit camera.position and camera.lookAt entirely (they default sensibly), which keeps the JSON compact — always prefer setting camera.shot and omitting the vectors. Camera movement MUST be exactly one of: static, push-in, pull-back, orbit, pan-left, pan-right, handheld (do not use synonyms such as dolly, tracking, crane or zoom). Lighting MUST be exactly one of: daylight, studio, night, sunset, interior, dramatic${request.productionMode ? ', warm-interior, space' : ''}; lighting changes the actual light rig per scene, so use it deliberately. Transition MUST be exactly one of: cut, fade, whip, impact, match. Caption shape: {text,start,end}; captions are short keyword overlays (1-4 words), timed inside their scene. A character may change clothes between scenes by adding wardrobe entries [{characterId,outfit,outfitColor?}] on the scene where the change happens; identity (face, hair, body) is preserved automatically. Visual effects are data objects only: {type:'sparks'|'glow'|'impact-ripple',start,end,targetId?,position?,color?}; targetId must be a prop in the same scene; effects center on their target automatically. Sound effect cues are {type:'impact'|'whoosh'|'riser'|'tick'|'shimmer'|'pop'|'glitch'|'alarm',at,volume?,targetId?}; their audio is synthesized locally, never fetched from an external media API. Scenes must cover the complete plan duration without gaps or overlaps. Every character and asset reference must resolve. Use realistic, reusable asset keys, visually distinct character configurations, multiple meaningful shots, camera movement and interactions when the story calls for them. Do not invent additional dialogue: scene narration must preserve the approved script in order. Use the original Zach procedural human/props/environment vocabulary, not emoji, stick figures, slides or static portraits.`;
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
  if (request.productionMode && request.productionType === 'story' && typeof onStage === 'function') await onStage('writing_story');
  const validateScript = value => {
    try { validateZachScript(value, request.durationSeconds, request.speechRateWpm, request.productionMode ? request.productionType : null); return true; }
    catch { return false; }
  };
  validateScript.describe = value => {
    try { validateZachScript(value, request.durationSeconds, request.speechRateWpm, request.productionMode ? request.productionType : null); return 'valid'; }
    catch (error) { return error.message; }
  };
  const script = validateZachScript(
    await generate(request.productionMode && request.productionType === 'story' ? 'story-writer' : 'script', scriptPrompt(request), validateScript),
    request.durationSeconds,
    request.speechRateWpm,
    request.productionMode ? request.productionType : null,
  );
  if (typeof onStage === 'function') await onStage('planning_scenes');
  const normalizeNarration = value => String(value).toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const makeScenePlanValidator = targetRequest => {
    // The narration equality is deliberately NOT checked here: scene narration
    // is deterministically re-segmented from the approved script afterwards
    // (realignSceneNarrationToScript), so paraphrased scene text from the model
    // is repairable instead of fatal.
    const validate = value => {
      try {
        const normalized = normalizeZachScenePlanOutput(value);
        const validated = validateZachScenePlan(normalized);
        return validated.version === (targetRequest.productionMode ? 2 : 1)
          && (!targetRequest.productionMode || validated.productionType === targetRequest.productionType)
          && validated.title === script.title
          && validated.aspectRatio === targetRequest.aspectRatio
          && validated.fps === targetRequest.fps
          && validated.durationSeconds <= targetRequest.durationSeconds * 1.2
          && (normalized.resolution === undefined || normalized.resolution === targetRequest.resolution);
      } catch { return false; }
    };
    validate.describe = value => {
      try {
        const normalized = normalizeZachScenePlanOutput(value);
        const validated = validateZachScenePlan(normalized);
        if (validated.version !== (targetRequest.productionMode ? 2 : 1)) return 'Scene plan version does not match the requested production mode.';
        if (targetRequest.productionMode && validated.productionType !== targetRequest.productionType) return 'Scene plan productionType does not match the classified topic.';
        if (validated.title !== script.title) return 'Scene plan title must exactly match script title.';
        if (validated.aspectRatio !== targetRequest.aspectRatio || validated.fps !== targetRequest.fps) return 'Scene plan aspect ratio or FPS does not match the request.';
        if (validated.durationSeconds > targetRequest.durationSeconds * 1.2) return 'Scene plan exceeds requested maximum duration.';
        if (normalized.resolution !== undefined && normalized.resolution !== targetRequest.resolution) return 'Scene plan resolution does not match the request.';
        return 'valid';
      } catch (error) { return error.message; }
    };
    return validate;
  };
  let effectiveRequest = request;
  let fallbackReason = null;
  let scenePlanRaw = null;
  let lastPlanError = '';
  const validator = makeScenePlanValidator(request);
  const attempts = request.productionMode ? 3 : 1;
  const initialPrompt = scenePrompt(request, script);
  for (let attempt = 0; attempt < attempts; attempt++) {
    const repair = attempt === 0 ? '' : `\\n\\nREPAIR ATTEMPT ${attempt + 1}/3. Previous plan failed lint: ${lastPlanError}. Return a corrected complete JSON plan. Previous invalid plan: ${JSON.stringify(scenePlanRaw).slice(0, 14000)}`;
    try {
      const candidate = await generate(attempt === 0 ? 'scene-plan' : 'scene-plan-repair', initialPrompt + repair, validator);
      if (validator(candidate)) { scenePlanRaw = candidate; break; }
      lastPlanError = validator.describe(candidate);
      scenePlanRaw = candidate;
    } catch (error) { lastPlanError = error.message || String(error); }
  }
  if (!scenePlanRaw || !validator(scenePlanRaw)) {
    if (!request.productionMode) throw new Error('Zach scene plan failed validation: ' + (lastPlanError || 'unknown validation error'));
    effectiveRequest = { ...request, productionMode: false, renderProfile: 'fast' };
    fallbackReason = 'V2 scene-plan lint failed after three attempts; safely fell back to the unchanged v1 scene plan path. ' + lastPlanError;
    const v1Validator = makeScenePlanValidator(effectiveRequest);
    const fallbackRaw = await generate('scene-plan-v1-fallback', scenePrompt(effectiveRequest, script), v1Validator);
    if (!v1Validator(fallbackRaw)) throw new Error('Both v2 planning and v1 fallback failed: ' + v1Validator.describe(fallbackRaw));
    scenePlanRaw = fallbackRaw;
  }
  const normalizedPlan = normalizeZachScenePlanOutput(scenePlanRaw);
  // Deterministic narration re-segmentation: scene narration becomes contiguous
  // slices of the approved script. Dialogue scenes (v2) are left untouched so
  // their dialogue lines keep matching their narration.
  const hasDialogueScenes = normalizedPlan.scenes?.some(scene => Array.isArray(scene.dialogue) && scene.dialogue.length) || false;
  const narratedPlan = hasDialogueScenes ? normalizedPlan : realignSceneNarrationToScript(normalizedPlan, script);
  const scenePlan = validateZachScenePlan({
    ...narratedPlan,
    resolution: effectiveRequest.resolution,
    visualStyle: effectiveRequest.visualStyle,
  });
  if (scenePlan.title !== script.title) throw new Error('Scene plan title must match the approved script title.');
  if (scenePlan.durationSeconds > request.durationSeconds * 1.2) throw new RangeError('Scene plan exceeds the requested maximum runtime.');
  if (scenePlan.aspectRatio !== request.aspectRatio || scenePlan.fps !== request.fps) {
    throw new Error('Scene plan video settings do not match the validated generation request.');
  }
  const sceneNarration = scenePlan.scenes.map(scene => scene.narration).join(' ');
  if (normalizeNarration(sceneNarration) !== normalizeNarration(script.narration)) {
    throw new Error('Scene narration must reproduce the approved script exactly, in order, after deterministic re-segmentation.');
  }
  // Semantic-variety pass: audit the plan and deterministically diversify any
  // repeated camera/lighting treatment before the plan is approved and frozen.
  const varietyAuditBefore = auditZachPlanVariety(scenePlan);
  let finalPlan = scenePlan;
  let varietyRepairs = [];
  if (varietyAuditBefore.findings.length) {
    const repaired = repairZachPlanVariety(scenePlan);
    if (repaired.applied.length) {
      finalPlan = validateZachScenePlan(repaired.plan);
      varietyRepairs = repaired.applied;
    }
  }
  const varietyAudit = auditZachPlanVariety(finalPlan);
  return Object.freeze({ request: effectiveRequest, script, scenePlan: finalPlan, fallbackReason, varietyAudit, varietyRepairs });
}
