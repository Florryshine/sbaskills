import { classifyZachTopic, validateZachPrimitiveRecipe } from './v2-foundations.mjs';
const DURATIONS = new Set([30, 45, 60, 90, 120, 180, 300, 480]);
const ASPECT_RATIOS = new Set(['9:16', '16:9', '1:1']);
const RESOLUTIONS = new Set(['720p', '1080p']);
const FPS_VALUES = new Set([24, 30, 60]);
const VOICE_IDS = new Set(['host_a', 'host_b', 'host_c', 'host_d', 'host_e', 'host_f']);
const LEGACY_VOICE_IDS = new Set(['host_a', 'host_b']);
const LEGACY_OUTFITS = new Set(['vest','chainmail','plate','knight','archer','lab-coat','scrubs','suit','uniform','shirt','jacket']);
const V2_OUTFITS = new Set([...LEGACY_OUTFITS,'dress','apron','chef-uniform']);
const VISUAL_STYLES = new Set(['cinematic', 'bright', 'dramatic', 'clean']);
const INPUT_MODES = new Set(['topic', 'question', 'story', 'script', 'explanation']);
const RENDER_PROFILES = new Set(['fast', 'standard']);
const PRODUCTION_TYPES = new Set(['story', 'science-space', 'biology-body', 'history-place', 'process-machine', 'data-economics', 'abstract']);
const ACTIONS = new Set([
  'idle', 'walk', 'run', 'turn', 'look', 'point', 'wave', 'sit', 'stand',
  'fall', 'jump', 'react', 'hold', 'pickup', 'throw', 'push', 'pull',
  'defend', 'block', 'punch', 'kick', 'fight', 'talk', 'gesture', 'lift',
]);
const TRANSITIONS = new Set(['cut', 'fade', 'whip', 'impact', 'match']);
const CAMERA_MOVEMENTS = new Set(['static', 'push-in', 'pull-back', 'orbit', 'pan-left', 'pan-right', 'handheld']);
const LIGHTING = new Set(['daylight', 'studio', 'night', 'sunset', 'interior', 'dramatic']);
const V2_LIGHTING = new Set([...LIGHTING, 'warm-interior', 'space']);
const SOUND_EFFECTS = new Set(['impact', 'whoosh', 'riser', 'tick', 'shimmer', 'pop', 'glitch', 'alarm']);

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const CAMERA_ALIASES = new Map([
  ['none', 'static'], ['locked', 'static'], ['fixed', 'static'],
  ['dolly-in', 'push-in'], ['dolly forward', 'push-in'], ['zoom-in', 'push-in'], ['zoom', 'push-in'], ['tracking', 'push-in'], ['track-in', 'push-in'],
  ['dolly-out', 'pull-back'], ['zoom-out', 'pull-back'], ['track-out', 'pull-back'],
  ['pan left', 'pan-left'], ['left-pan', 'pan-left'], ['pan right', 'pan-right'], ['right-pan', 'pan-right'],
  ['orbit-left', 'orbit'], ['orbit-right', 'orbit'], ['orbiting', 'orbit'],
]);
const LIGHTING_ALIASES = new Map([
  ['natural', 'daylight'], ['day', 'daylight'], ['golden-hour', 'sunset'],
  ['indoors', 'interior'], ['moody', 'dramatic'], ['dark', 'night'],
]);
const TRANSITION_ALIASES = new Map([
  ['hard-cut', 'cut'], ['hard cut', 'cut'], ['crossfade', 'fade'],
  ['cross-fade', 'fade'], ['whip-pan', 'whip'], ['match-cut', 'match'],
  ['impact-cut', 'impact'],
]);

function normalizeEnum(value, allowed, aliases, fallback, label) {
  const key = typeof value === 'string' ? value.trim().toLowerCase().replace(/_/g, '-').replace(/\s+/g, ' ') : '';
  if (allowed.has(key)) return key;
  if (aliases.has(key)) return aliases.get(key);
  if (fallback) return fallback;
  fail(label + ' is unsupported: ' + String(value));
}

/** Normalize common LLM camera/lighting vocabulary without weakening structural validation. */
export function normalizeZachScenePlanOutput(input) {
  let plan = input;
  for (let depth = 0; depth < 3 && isObject(plan) && !Array.isArray(plan.scenes); depth++) {
    const nested = ['scenePlan', 'scene_plan', 'plan', 'result', 'data', 'output']
      .map(key => plan[key]).find(value => isObject(value) && Array.isArray(value.scenes));
    if (!nested) break;
    plan = nested;
  }
  if (!isObject(plan)) return plan;
  const version = plan.version === '1' ? 1 : plan.version === '2' ? 2 : plan.version;
  if (!Array.isArray(plan.scenes)) return { ...plan, version };
  return {
    ...plan,
    version,
    scenes: plan.scenes.map(scene => {
      if (!isObject(scene)) return scene;
      const camera = isObject(scene.camera) ? {
        ...scene.camera,
        movement: normalizeEnum(scene.camera.movement, CAMERA_MOVEMENTS, CAMERA_ALIASES, null, 'Camera movement'),
      } : scene.camera;
      return {
        ...scene,
        camera,
        lighting: normalizeEnum(scene.lighting, plan.version === 2 ? V2_LIGHTING : LIGHTING, LIGHTING_ALIASES, null, 'Lighting'),
        transition: normalizeEnum(scene.transition, TRANSITIONS, TRANSITION_ALIASES, null, 'Transition'),
      };
    }),
  };
}

const isFiniteNumber = value => typeof value === 'number' && Number.isFinite(value);
const fail = message => { throw new TypeError(message); };

function assertV2DataOnly(value, path = 'scene plan') {
  if (Array.isArray(value)) {
    value.forEach((item, index) => assertV2DataOnly(item, path + '[' + index + ']'));
    return;
  }
  if (!value || typeof value !== 'object') {
    if (typeof value === 'string' && /(?:https?:\/\/|javascript:|data:)/i.test(value)) fail(path + ' must not contain URLs or executable payloads.');
    return;
  }
  for (const [key, item] of Object.entries(value)) {
    if (/(code|script|url|uri|src|href|module|html|javascript)/i.test(key)) fail(path + '.' + key + ' is not permitted in a data-only v2 plan.');
    assertV2DataOnly(item, path + '.' + key);
  }
}


function boundedText(value, label, max = 5000) {
  if (typeof value !== 'string' || !value.trim() || value.length > max) fail(`${label} is required and must be at most ${max} characters.`);
  return value.trim();
}

function validateTimedRange(item, start, end, label) {
  if (!isObject(item) || !isFiniteNumber(item.start) || !isFiniteNumber(item.end)) fail(`${label} must have numeric start and end times.`);
  if (item.start < start || item.end > end || item.end <= item.start) fail(`${label} timing must remain inside its scene.`);
}

export function estimateNarrationDuration(text, speechRateWpm = 150) {
  boundedText(text, 'Narration');
  if (!isFiniteNumber(speechRateWpm) || speechRateWpm < 60 || speechRateWpm > 240) {
    fail('Speech rate must be between 60 and 240 words per minute.');
  }
  const words = text.trim().split(/\s+/u).filter(Boolean).length;
  return words / speechRateWpm * 60;
}

export function validateZachGenerationRequest(input) {
  if (!isObject(input)) fail('Generation request must be an object.');
  const topic = boundedText(input.topic, 'Topic', 12000);
  const durationSeconds = input.durationSeconds ?? 60;
  const aspectRatio = input.aspectRatio ?? '9:16';
  const resolution = input.resolution ?? '1080p';
  const fps = input.fps ?? 30;
  const speechRateWpm = input.speechRateWpm ?? 150;
  const voiceId = input.voiceId ?? 'host_b';
  const visualStyle = input.visualStyle ?? 'cinematic';
  const inputMode = input.inputMode ?? 'topic';
  const productionMode = input.productionMode === true;
  const productionType = classifyZachTopic(topic, inputMode);
  const renderProfile = input.renderProfile ?? 'fast';
  if (!DURATIONS.has(durationSeconds)) fail('Duration must be one of 30, 45, 60, 90, 120, 180, 300, or 480 seconds.');
  if (!ASPECT_RATIOS.has(aspectRatio)) fail('Unsupported aspect ratio.');
  if (!RESOLUTIONS.has(resolution)) fail('Unsupported resolution.');
  if (!FPS_VALUES.has(fps)) fail('Frame rate must be 24, 30, or 60 FPS.');
  if (!isFiniteNumber(speechRateWpm) || speechRateWpm < 60 || speechRateWpm > 240) fail('Speech rate must be between 60 and 240 words per minute.');
  if (!LEGACY_VOICE_IDS.has(voiceId)) fail('Default narrator voice must be host_a or host_b.');
  if (!VISUAL_STYLES.has(visualStyle)) fail('Visual style must be cinematic, bright, dramatic or clean.');
  if (!INPUT_MODES.has(inputMode)) fail('Input mode must be topic, question, story, script or explanation.');
  if (input.productionMode !== undefined && typeof input.productionMode !== 'boolean') fail('productionMode must be a boolean.');
  if (!RENDER_PROFILES.has(renderProfile)) fail('renderProfile must be fast or standard.');
  if (!productionMode && renderProfile !== 'fast') fail('The standard render profile is only available in Zach 3D v2.');
  return Object.freeze({
    topic,
    durationSeconds,
    aspectRatio,
    resolution,
    fps,
    speechRateWpm,
    audience: typeof input.audience === 'string' ? input.audience.trim().slice(0, 160) : 'general audience',
    voiceId,
    visualStyle,
    inputMode,
    productionMode,
    productionType,
    renderProfile,
  });
}

export function validateZachScenePlan(plan) {
  if (!isObject(plan) || ![1, 2].includes(plan.version)) fail('Scene plan must be a version 1 or version 2 object.');
  if (plan.version === 2 && !PRODUCTION_TYPES.has(plan.productionType)) fail('Version 2 scene plans must declare a supported productionType.');
  if (plan.version === 2) assertV2DataOnly(plan);
  const title = boundedText(plan.title, 'Scene plan title', 160);
  if (!isFiniteNumber(plan.durationSeconds) || plan.durationSeconds < 1 || plan.durationSeconds > 480) fail('Scene plan duration must be between 1 and 480 seconds.');
  if (!ASPECT_RATIOS.has(plan.aspectRatio)) fail('Scene plan aspect ratio is unsupported.');
  if (!FPS_VALUES.has(plan.fps)) fail('Scene plan frame rate is unsupported.');
  const resolution = plan.resolution ?? '1080p';
  const visualStyle = plan.visualStyle ?? 'cinematic';
  if (!RESOLUTIONS.has(resolution)) fail('Scene plan resolution is unsupported.');
  if (!VISUAL_STYLES.has(visualStyle)) fail('Scene plan visual style is unsupported.');
  if (!Array.isArray(plan.characters) || plan.characters.length < 1 || plan.characters.length > 20) fail('Scene plan must register between 1 and 20 characters.');
  if (!Array.isArray(plan.assets) || plan.assets.length > 200) fail('Scene plan assets must be an array of at most 200 items.');
  if (!Array.isArray(plan.scenes) || plan.scenes.length < 1 || plan.scenes.length > 100) fail('Scene plan must contain between 1 and 100 scenes.');

  const characterIds = new Set();
  for (const character of plan.characters) {
    if (!isObject(character)) fail('Character entries must be objects.');
    const id = boundedText(character.id, 'Character ID', 80);
    if (characterIds.has(id)) fail(`Duplicate character ID: ${id}.`);
    characterIds.add(id);
    if (!isObject(character.appearance)) fail(`Character ${id} needs a structured appearance.`);
    for (const field of ['gender', 'skinTone', 'hair', 'outfit']) boundedText(character.appearance[field], `Character ${id} appearance ${field}`, 100);
    if (!['light', 'medium', 'tan', 'dark', 'deep'].includes(character.appearance.skinTone.toLowerCase())) fail(`Character ${id} has an unsupported skinTone palette.`);
    if (!['male', 'female', 'neutral'].includes(character.appearance.gender.toLowerCase())) fail(`Character ${id} has an unsupported gender presentation.`);
    if (!['short', 'long', 'braids', 'afro', 'curly', 'ponytail', 'bald'].includes(character.appearance.hair.toLowerCase())) fail(`Character ${id} has an unsupported hairstyle.`);
    if (!(plan.version === 2 ? V2_OUTFITS : LEGACY_OUTFITS).has(character.appearance.outfit.toLowerCase())) fail(`Character ${id} has an unsupported outfit preset for scene-plan v${plan.version}.`);
    for (const field of ['skinColor', 'hairColor', 'outfitColor']) if (character.appearance[field] !== undefined && (typeof character.appearance[field] !== 'string' || !/^#[0-9a-f]{6}$/i.test(character.appearance[field]))) fail(`Character ${id} ${field} must be a six-digit hex colour.`);
    if (character.appearance.heightScale !== undefined && (!isFiniteNumber(character.appearance.heightScale) || character.appearance.heightScale < 0.75 || character.appearance.heightScale > 1.25)) fail(`Character ${id} heightScale must be between 0.75 and 1.25.`);
    if (character.appearance.bodyType !== undefined && !['slender', 'average', 'athletic', 'stocky'].includes(character.appearance.bodyType)) fail(`Character ${id} has an unsupported bodyType.`);
    if (character.appearance.faceShape !== undefined && (plan.version !== 2 || !['oval','round','angular','broad','long'].includes(character.appearance.faceShape))) fail(`Character ${id} has an unsupported faceShape for scene-plan v${plan.version}.`);
    if (character.appearance.ageGroup !== undefined && !['child', 'teen', 'adult', 'older-adult'].includes(character.appearance.ageGroup)) fail(`Character ${id} has an unsupported ageGroup.`);
    if (character.voiceId !== undefined && !(plan.version === 2 ? VOICE_IDS : LEGACY_VOICE_IDS).has(character.voiceId)) fail(`Character ${id} voiceId is unsupported for scene-plan v${plan.version}.`);
  }

  const assetIds = new Set();
  const assetTypes = new Map();
  for (const asset of plan.assets) {
    if (!isObject(asset)) fail('Asset entries must be objects.');
    const id = boundedText(asset.id, 'Asset ID', 100);
    if (assetIds.has(id)) fail(`Duplicate asset ID: ${id}.`);
    if (!['prop', 'environment'].includes(asset.type)) fail(`Unsupported asset type for ${id}.`);
    boundedText(asset.asset, `Asset ${id} registry key`, 120);
    if (plan.version === 2 && !/^[a-z0-9][a-z0-9-]{0,79}$/i.test(asset.asset)) fail(`Version 2 asset ${id} must name a registry ID, not code or a URL.`);
    if (asset.recipe !== undefined && plan.version !== 2) fail(`Procedural recipes are only supported in version 2 plans.`);
    if (asset.recipe !== undefined) { try { validateZachPrimitiveRecipe(asset.recipe); } catch (error) { fail(`Asset ${id} has an invalid procedural recipe: ${error.message}`); } }
    assetIds.add(id);
    assetTypes.set(id, asset.type);
  }

  let cursor = 0;
  const sceneIds = new Set();
  const speakingCharacterIds = new Set();
  for (const scene of plan.scenes) {
    if (!isObject(scene)) fail('Scene entries must be objects.');
    boundedText(scene.id, 'Scene ID', 80);
    if (sceneIds.has(scene.id)) fail(`Duplicate scene ID: ${scene.id}.`);
    sceneIds.add(scene.id);
    if (!isFiniteNumber(scene.start) || !isFiniteNumber(scene.end) || scene.start < 0 || scene.end <= scene.start || scene.end > plan.durationSeconds) {
      fail(`Scene ${scene.id} has invalid time or duration bounds.`);
    }
    if (Math.abs(scene.start - cursor) > 0.001) fail(`Scene timing must be contiguous; overlap or gap before ${scene.id}.`);
    cursor = scene.end;
    boundedText(scene.narration, `Scene ${scene.id} narration`, 12000);
    if (!Array.isArray(scene.characters) || scene.characters.length < 1) fail(`Scene ${scene.id} must identify participating characters.`);
    if (scene.speakerId !== undefined && (typeof scene.speakerId !== 'string' || !scene.characters.includes(scene.speakerId))) fail(`Scene ${scene.id} speakerId must identify a participating character.`);
    if (new Set(scene.characters).size !== scene.characters.length) fail(`Scene ${scene.id} contains duplicate character references.`);
    for (const id of scene.characters) if (!characterIds.has(id)) fail(`Scene ${scene.id} references unknown character ${id}.`);
    if (typeof scene.environment !== 'string' || !assetIds.has(scene.environment) || assetTypes.get(scene.environment) !== 'environment') {
      fail(`Scene ${scene.id} references a missing environment asset.`);
    }
    if (!Array.isArray(scene.props)) fail(`Scene ${scene.id} props must be an array.`);
    if (new Set(scene.props).size !== scene.props.length) fail(`Scene ${scene.id} contains duplicate prop references.`);
    for (const id of scene.props) if (!assetIds.has(id) || assetTypes.get(id) !== 'prop') fail(`Scene ${scene.id} references missing prop ${id}.`);
    if (!Array.isArray(scene.actions) || scene.actions.length > 200) fail(`Scene ${scene.id} actions must be an array of at most 200 items.`);
    if (scene.dialogue !== undefined) {
      if (plan.version !== 2 || !Array.isArray(scene.dialogue) || scene.dialogue.length < 1 || scene.dialogue.length > 24) fail(`Scene ${scene.id} dialogue is only supported as 1-24 lines in v2.`);
      const dialogueText=[];
      for (const [lineIndex,line] of scene.dialogue.entries()) {
        if (!isObject(line) || !characterIds.has(line.characterId) || !scene.characters.includes(line.characterId)) fail(`Scene ${scene.id} dialogue line ${lineIndex+1} references a non-participating character.`);
        dialogueText.push(boundedText(line.text, `Scene ${scene.id} dialogue line`, 1200));
        if (line.emotion !== undefined && !['dramatic','neutral','excited','shocked','curious','serious','calm','playful','emphatic'].includes(line.emotion)) fail(`Scene ${scene.id} dialogue line has an unsupported emotion.`);
      }
      if (dialogueText.join(' ').replace(/[^\p{L}\p{N}]+/gu,' ').toLowerCase().trim() !== scene.narration.replace(/[^\p{L}\p{N}]+/gu,' ').toLowerCase().trim()) fail(`Scene ${scene.id} dialogue text must reproduce its narration in order.`);
    }
    const talkActions = scene.actions.filter(action => action?.type === 'talk');
    if (scene.dialogue?.length) for (const line of scene.dialogue) speakingCharacterIds.add(line.characterId);
    else if (scene.speakerId) speakingCharacterIds.add(scene.speakerId);
    else if (talkActions.length) for (const action of talkActions) speakingCharacterIds.add(action.characterId);
    else speakingCharacterIds.add(scene.characters[0]);
    if (talkActions.length > 1 && (!scene.dialogue || !talkActions.every(action => scene.dialogue.some(line => line.characterId === action.characterId)))) fail(`Scene ${scene.id} multi-speaker talk actions require matching v2 dialogue lines.`);
    if (scene.speakerId && scene.actions.some(action => action?.type === 'talk' && action.characterId !== scene.speakerId)) fail(`Scene ${scene.id} speakerId must match its talk action.`);
    for (const action of scene.actions) {
      if (!isObject(action) || !characterIds.has(action.characterId)) fail(`Scene ${scene.id} action references an unknown character.`);
      if (!ACTIONS.has(action.type)) fail(`Scene ${scene.id} has unsupported action ${action.type}.`);
      if (!isFiniteNumber(action.start) || !isFiniteNumber(action.end) || action.start < scene.start || action.end > scene.end || action.end <= action.start) {
        fail(`Scene ${scene.id} action timing is outside its scene.`);
      }
      if (action.targetId && !scene.characters.includes(action.targetId) && !scene.props.includes(action.targetId)) fail(`Scene ${scene.id} action references a target not present in that scene.`);
    }
    if (!isObject(scene.camera) || !Array.isArray(scene.camera.position) || scene.camera.position.length !== 3 || !scene.camera.position.every(isFiniteNumber) || !Array.isArray(scene.camera.lookAt) || scene.camera.lookAt.length !== 3 || !scene.camera.lookAt.every(isFiniteNumber)) {
      fail(`Scene ${scene.id} camera needs finite position and lookAt vectors.`);
    }
    if (!CAMERA_MOVEMENTS.has(scene.camera.movement)) fail(`Scene ${scene.id} has an unsupported camera movement.`);
    if (!(plan.version === 2 ? V2_LIGHTING : LIGHTING).has(scene.lighting)) fail(`Scene ${scene.id} has unsupported lighting for scene-plan v${plan.version}.`);
    if (!Array.isArray(scene.effects) || !Array.isArray(scene.soundEffects) || !Array.isArray(scene.captions)) fail(`Scene ${scene.id} effects, soundEffects and captions must be arrays.`);
    for (const sound of scene.soundEffects) {
      if (!isObject(sound) || !SOUND_EFFECTS.has(sound.type)) fail(`Scene ${scene.id} contains an unsupported sound effect.`);
      if (!isFiniteNumber(sound.at) || sound.at < scene.start || sound.at >= scene.end) fail(`Scene ${scene.id} sound effect timing is outside its scene.`);
      if (sound.volume !== undefined && (!isFiniteNumber(sound.volume) || sound.volume < 0 || sound.volume > 1)) fail(`Scene ${scene.id} sound effect volume must be between 0 and 1.`);
      if (sound.targetId && !scene.props.includes(sound.targetId)) fail(`Scene ${scene.id} sound effect references a prop not present in that scene.`);
    }
    for (const effect of scene.effects) {
      if (!isObject(effect) || !['sparks', 'glow', 'impact-ripple'].includes(effect.type)) fail(`Scene ${scene.id} contains an unsupported visual effect.`);
      if (!isFiniteNumber(effect.start) || !isFiniteNumber(effect.end) || effect.start < scene.start || effect.end > scene.end || effect.end <= effect.start) fail(`Scene ${scene.id} effect timing is outside its scene.`);
      if (effect.targetId && !scene.props.includes(effect.targetId)) fail(`Scene ${scene.id} effect references a prop not present in that scene.`);
      if (effect.position !== undefined && (!Array.isArray(effect.position) || effect.position.length !== 3 || !effect.position.every(isFiniteNumber))) fail(`Scene ${scene.id} effect position must be a 3D vector.`);
      if (effect.color !== undefined && (typeof effect.color !== 'string' || !/^#[0-9a-f]{6}$/i.test(effect.color))) fail(`Scene ${scene.id} effect color must be a six-digit hex value.`);
    }
    if (scene.effects.length > 50 || scene.soundEffects.length > 100 || scene.captions.length > 100) fail(`Scene ${scene.id} contains too many timed overlays or audio cues.`);
    for (const caption of scene.captions) {
      boundedText(caption.text, `Scene ${scene.id} caption`, 180);
      validateTimedRange(caption, scene.start, scene.end, 'Caption');
    }
    if (!TRANSITIONS.has(scene.transition)) fail(`Scene ${scene.id} has unsupported transition.`);
  }
  if (Math.abs(cursor - plan.durationSeconds) > 0.001) fail('Scenes must cover the complete requested duration.');
  if (plan.version === 2 && speakingCharacterIds.size <= 6) {
    const speakingVoices = [...speakingCharacterIds].map(id => plan.characters.find(character => character.id === id)?.voiceId);
    if (speakingVoices.some(voice => !voice)) fail('Every speaking character in a v2 plan must declare a voiceId.');
    if (new Set(speakingVoices).size !== speakingVoices.length) fail('Speaking characters in a v2 plan must use distinct voiceIds when the cast has six or fewer speakers.');
  }
  return Object.freeze({ ...plan, resolution, visualStyle });
}
