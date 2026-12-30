import { classifyZachTopic, validateZachPrimitiveRecipe } from './v2-foundations.mjs';
const DURATIONS = new Set([30, 45, 60, 90, 120, 180, 300, 480]);
const ASPECT_RATIOS = new Set(['9:16', '16:9', '1:1']);
const RESOLUTIONS = new Set(['720p', '1080p']);
const FPS_VALUES = new Set([24, 30, 60]);
const VOICE_IDS = new Set(['host_a', 'host_b', 'host_c', 'host_d', 'host_e', 'host_f']);
const LEGACY_VOICE_IDS = new Set(['host_a', 'host_b']);
// The engine builds every outfit in both plan versions; the v2 superset adds
// data-only recipes, dialogue and registry assets — not wardrobe restrictions.
const LEGACY_OUTFITS = new Set(['vest','chainmail','plate','knight','archer','lab-coat','scrubs','suit','uniform','shirt','jacket','dress','apron','chef-uniform']);
const V2_OUTFITS = LEGACY_OUTFITS;
const VISUAL_STYLES = new Set(['cinematic', 'bright', 'dramatic', 'clean']);
const INPUT_MODES = new Set(['topic', 'question', 'story', 'script', 'explanation']);
const RENDER_PROFILES = new Set(['fast', 'standard']);
const PRODUCTION_TYPES = new Set(['story', 'science-space', 'biology-body', 'history-place', 'process-machine', 'data-economics', 'abstract']);
const ACTIONS = new Set([
  'idle', 'walk', 'run', 'turn', 'look', 'point', 'wave', 'sit', 'stand',
  'fall', 'jump', 'react', 'hold', 'pickup', 'throw', 'push', 'pull',
  'defend', 'block', 'punch', 'kick', 'fight', 'talk', 'gesture', 'lift',
  'dance', 'climb', 'crawl', 'listen', 'carry', 'drop', 'catch', 'open', 'close',
  'hug', 'handshake', 'dodge', 'getup', 'laugh', 'cry', 'nod', 'shake-head',
  'drink', 'read', 'write', 'type', 'phone', 'think', 'shrug', 'cheer', 'sneak', 'land',
]);
const TRANSITIONS = new Set(['cut', 'fade', 'whip', 'impact', 'match']);
const CAMERA_MOVEMENTS = new Set(['static', 'push-in', 'pull-back', 'orbit', 'pan-left', 'pan-right', 'handheld']);
const CAMERA_SHOTS = new Set(['wide', 'medium', 'close', 'extreme-close', 'low-angle', 'high-angle', 'over-shoulder', 'follow']);
const CAMERA_MOVEMENT_FALLBACK = 'static';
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
  // LLMs often number ids; stringify numeric ids and every reference to them
  // so the strict reference checks compare like with like.
  const asId = value => typeof value === 'number' && Number.isFinite(value) ? String(value) : value;
  const NAMED_COLORS = {
    red: '#e0433c', blue: '#3468c0', green: '#3e9e5a', yellow: '#e6c23c', orange: '#e6843c',
    purple: '#7c4fc0', pink: '#e07aa8', brown: '#8a5a3c', black: '#20242c', white: '#f2f4f6',
    gray: '#8a929c', grey: '#8a929c', navy: '#26364a', teal: '#2e8a8a', maroon: '#7c3030',
    'light blue': '#7ab0e0', 'dark blue': '#22406e', 'light green': '#8ac47c', 'dark green': '#2c6e42',
    'warm blue': '#4a6e9e', beige: '#d8c8a8', cream: '#ede4cc', gold: '#d8b64a',
  };
  const normalizeHexColor = value => {
    if (typeof value !== 'string') return undefined;
    const key = value.trim().toLowerCase();
    if (/^#[0-9a-f]{3}$/.test(key)) return '#' + key.slice(1).split('').map(c => c + c).join('');
    if (/^#[0-9a-f]{6}$/.test(key)) return key;
    if (/^[0-9a-f]{6}$/.test(key)) return '#' + key;
    return NAMED_COLORS[key] || undefined;
  };
  const normalizeCharacters = characters => Array.isArray(characters) ? characters.map(character => {
    if (!isObject(character)) return character;
    const appearance = isObject(character.appearance) ? { ...character.appearance } : character.appearance;
    if (isObject(appearance)) {
      for (const field of ['skinColor', 'hairColor', 'outfitColor']) {
        if (appearance[field] !== undefined) {
          const normalized = normalizeHexColor(appearance[field]);
          if (normalized) appearance[field] = normalized;
          else delete appearance[field];
        }
      }
    }
    return { ...character, id: asId(character.id), appearance };
  }) : characters;
  const normalizeAssets = assets => Array.isArray(assets) ? assets.map(asset => {
    if (!isObject(asset)) return asset;
    return { ...asset, id: asId(asset.id) };
  }) : assets;
  // Registered character ids the plan may reference from any scene.
  const registeredCharacterIds = new Set((Array.isArray(plan.characters) ? plan.characters : []).map(item => isObject(item) ? asId(item.id) : null).filter(Boolean));
  // Asset resolution: scenes may name environments/props directly instead of
  // referencing declared asset ids; map names onto declared assets or declare them.
  const declaredAssets = Array.isArray(plan.assets) ? plan.assets.filter(isObject) : [];
  const assetsByKey = new Map(declaredAssets.map(asset => [String(asId(asset.asset) ?? '').toLowerCase(), asId(asset.id)]));
  const assetIdsByType = new Map();
  for (const asset of declaredAssets) {
    const type = String(asset.type || '').toLowerCase();
    if (!assetIdsByType.has(type)) assetIdsByType.set(type, []);
    assetIdsByType.get(type).push(asId(asset.id));
  }
  const resolveAssetReference = (reference, type) => {
    const key = asId(reference);
    if (!key) return key;
    const declaredIds = new Set(assetIdsByType.get(type) || []);
    if (declaredIds.has(key)) return key;
    const byKey = assetsByKey.get(String(key).toLowerCase());
    if (byKey && declaredIds.has(byKey)) return byKey;
    const single = declaredIds.size === 1 ? [...declaredIds][0] : null;
    if (single) return single;
    return null; // caller may declare a new asset
  };
  const pendingAssets = [];
  const DEFAULT_STAGE_ACTIONS = ['gesture', 'point', 'look', 'wave', 'think', 'nod'];
  let indexInScene = -1;
  const declareAsset = (type, key) => {
    const base = String(key).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || type;
    let id = base;
    let suffix = 2;
    const existing = new Set([...declaredAssets.map(asset => asId(asset.id)), ...pendingAssets.map(asset => asset.id)]);
    while (existing.has(id)) id = base + '-' + suffix++;
    const asset = { id, type, asset: String(key) };
    pendingAssets.push(asset);
    assetsByKey.set(String(key).toLowerCase(), id);
    const list = assetIdsByType.get(type) || [];
    list.push(id);
    assetIdsByType.set(type, list);
    return id;
  };
  const normalizedScenes = plan.scenes.map(scene => {
      indexInScene += 1;
      if (!isObject(scene)) return scene;
      const camera = (() => {
        if (!isObject(scene.camera)) return scene.camera;
        let movement = String(scene.camera.movement ?? '').trim().toLowerCase().replace(/[\s_]+/g, '-');
        let shot = typeof scene.camera.shot === 'string' ? scene.camera.shot.trim().toLowerCase() : scene.camera.shot;
        // LLMs put shot types in the movement slot; route them into camera.shot.
        if (CAMERA_SHOTS.has(movement)) {
          if (!shot) shot = movement;
          movement = CAMERA_MOVEMENT_FALLBACK;
        }
        movement = normalizeEnum(movement, CAMERA_MOVEMENTS, CAMERA_ALIASES, CAMERA_MOVEMENT_FALLBACK, 'Camera movement');
        if (shot !== undefined && !CAMERA_SHOTS.has(shot)) shot = undefined;
        // Shot-typed scenes compose from the staged cast; the model may omit
        // explicit vectors, so default them rather than failing validation.
        const position = Array.isArray(scene.camera.position) && scene.camera.position.length === 3
          ? scene.camera.position
          : [0, 1.5, 6];
        const lookAt = Array.isArray(scene.camera.lookAt) && scene.camera.lookAt.length === 3
          ? scene.camera.lookAt
          : [0, 1.2, 0];
        return { ...scene.camera, position, lookAt, movement, shot };
      })();
      // Reference repair: a named speaker or actor belongs in its scene's cast.
      // LLMs sometimes inline character objects in the cast list; take their ids.
      let sceneCharacters = Array.isArray(scene.characters)
        ? scene.characters.map(entry => isObject(entry) ? asId(entry.id) : asId(entry)).filter(id => !id || registeredCharacterIds.has(id))
        : scene.characters;
      const ensureParticipant = characterId => {
        if (!characterId || !registeredCharacterIds.has(characterId)) return;
        if (Array.isArray(sceneCharacters) && !sceneCharacters.includes(characterId)) sceneCharacters.push(characterId);
      };
      let speakerId = asId(scene.speakerId);
      let sceneActions = Array.isArray(scene.actions) ? scene.actions : scene.actions;
      if (Array.isArray(sceneActions)) {
        // collapse inlined target objects the way the cast list is collapsed
        for (const action of sceneActions) {
          if (isObject(action) && isObject(action.targetId)) {
            action.targetId = asId(action.targetId.id ?? action.targetId.name ?? action.targetId.asset);
          }
        }
      }
      if (Array.isArray(sceneActions)) {
        // Actions by characters the plan never registered are dropped: the
        // default staging below still gives the scene a performance.
        sceneActions = sceneActions.filter(action => !isObject(action) || registeredCharacterIds.has(asId(action.characterId)));
      }
      if (Array.isArray(sceneActions)) {
        const talkActions = sceneActions.filter(action => isObject(action) && action.type === 'talk');
        if (talkActions.length > 1) {
          // v1 scenes have a single speaker: merge same-character talk windows,
          // keep the first speaker's window when characters differ.
          const primary = talkActions[0];
          const sameSpeaker = talkActions.every(action => asId(action.characterId) === asId(primary.characterId));
          if (sameSpeaker) {
            const merged = { ...primary, start: Math.min(...talkActions.map(a => a.start)), end: Math.max(...talkActions.map(a => a.end)) };
            sceneActions = sceneActions.filter(action => !talkActions.includes(action)).concat(merged);
          } else {
            sceneActions = sceneActions.filter(action => !talkActions.includes(action)).concat(primary);
          }
        }
      }
      const talkActionCharacterIds = (Array.isArray(sceneActions) ? sceneActions : [])
        .filter(action => isObject(action) && action.type === 'talk')
        .map(action => asId(action.characterId));
      // speakerId must agree with the scene's talk actions; the talk action wins.
      if (talkActionCharacterIds.length && (!speakerId || !talkActionCharacterIds.includes(speakerId))) {
        speakerId = talkActionCharacterIds.find(id => registeredCharacterIds.has(id)) || null;
      }
      if (speakerId && !registeredCharacterIds.has(speakerId)) speakerId = null;
      ensureParticipant(speakerId);
      if (Array.isArray(sceneActions)) for (const action of sceneActions) if (isObject(action)) ensureParticipant(asId(action.characterId));
      if (Array.isArray(scene.dialogue)) for (const line of scene.dialogue) if (isObject(line)) ensureParticipant(asId(line.characterId));
      if (Array.isArray(scene.wardrobe)) for (const change of scene.wardrobe) if (isObject(change)) ensureParticipant(asId(change.characterId));
      // A Zach scene is always staged with at least one character on screen.
      if (!Array.isArray(sceneCharacters) || sceneCharacters.length === 0) {
        const fallbackCast = [...registeredCharacterIds][0];
        if (fallbackCast) sceneCharacters = Array.isArray(sceneCharacters) ? sceneCharacters : [];
        if (fallbackCast && Array.isArray(sceneCharacters)) sceneCharacters.push(fallbackCast);
      }
      // Environment/prop references resolve onto declared assets, or are declared.
      // Inlined prop objects collapse to a usable name instead of "[object Object]".
      const propEntryToKey = entry => {
        if (isObject(entry)) return asId(entry.id ?? entry.name ?? entry.asset ?? entry.type);
        return asId(entry);
      };
      const rawEnvironment = asId(scene.environment);
      const resolvedEnvironment = resolveAssetReference(rawEnvironment, 'environment') || (rawEnvironment ? declareAsset('environment', rawEnvironment) : undefined);
      const rawProps = Array.isArray(scene.props) ? scene.props.map(propEntryToKey) : scene.props;
      const resolvedProps = Array.isArray(rawProps)
        ? [...new Set(rawProps.filter(Boolean).map(propId => resolveAssetReference(propId, 'prop') || declareAsset('prop', propId)))]
        : rawProps;
      // action targetId may point at props declared by name in this scene
      const sceneTargets = new Set(resolvedProps);
      // Timing repair: model-specified times may spill past scene bounds; clamp
      // them into the scene so overlays stay valid without changing intent.
      const sceneStart = Number.isFinite(scene.start) ? scene.start : 0;
      const sceneEnd = Number.isFinite(scene.end) && scene.end > sceneStart ? scene.end : sceneStart + 1;
      const clampTime = (value, fallback) => {
        const numeric = Number(value);
        if (!Number.isFinite(numeric)) return fallback;
        return Math.min(sceneEnd, Math.max(sceneStart, numeric));
      };
      const resolvedActions = Array.isArray(sceneActions) ? sceneActions.map(action => {
        if (!isObject(action)) return action;
        const clampedStart = clampTime(action.start, sceneStart);
        const clampedEnd = clampTime(action.end, sceneEnd);
        const timed = {
          ...action,
          characterId: asId(action.characterId),
          targetId: asId(action.targetId),
          start: Math.min(clampedStart, clampedEnd === clampedStart ? clampedStart : clampedEnd),
          end: clampedEnd,
        };
        if (timed.end <= timed.start) timed.end = Math.min(sceneEnd, timed.start + 0.1);
        const targetId = timed.targetId;
        if (!targetId) return timed;
        if (sceneTargets.has(targetId) || registeredCharacterIds.has(targetId)) return timed;
        const resolvedTarget = resolveAssetReference(targetId, 'prop');
        if (resolvedTarget && !sceneTargets.has(resolvedTarget)) sceneTargets.add(resolvedTarget);
        return {
          ...timed,
          targetId: resolvedTarget || (registeredCharacterIds.has(targetId) ? targetId : declareAsset('prop', targetId)),
        };
      }) : sceneActions;
      // effects and sound cues may add scene props; resolve them before props
      // are finalized so every reference validates against the same set.
      const resolveCueTarget = targetRef => {
        const targetId = asId(targetRef);
        if (targetId === undefined) return undefined;
        if (sceneTargets.has(targetId)) return targetId;
        const resolvedTarget = resolveAssetReference(targetId, 'prop');
        if (resolvedTarget) { sceneTargets.add(resolvedTarget); return resolvedTarget; }
        return null;
      };
      const normalizedEffects = (Array.isArray(scene.effects) ? scene.effects : []).map(effect => {
        if (!isObject(effect)) return effect;
        let normalized = effect;
        if (effect.targetId !== undefined) {
          const resolvedTarget = resolveCueTarget(effect.targetId);
          if (resolvedTarget) normalized = { ...normalized, targetId: resolvedTarget };
          else { const { targetId: _dropped, ...rest } = normalized; normalized = rest; }
        }
        if (normalized.color !== undefined) {
          const color = normalizeHexColor(normalized.color);
          if (color) normalized = { ...normalized, color };
          else { const { color: _droppedColor, ...rest } = normalized; normalized = rest; }
        }
        if (Number.isFinite(normalized.start) && Number.isFinite(normalized.end)) {
          const start = clampTime(normalized.start, sceneStart);
          const end = clampTime(normalized.end, sceneEnd);
          if (end > start) normalized = { ...normalized, start, end };
          else return null;
        }
        return normalized;
      }).filter(Boolean);
      const normalizedSoundEffects = (Array.isArray(scene.soundEffects) ? scene.soundEffects : []).map(cue => {
        if (!isObject(cue)) return cue;
        let normalized = cue;
        if (cue.targetId !== undefined) {
          const resolvedTarget = resolveCueTarget(cue.targetId);
          if (resolvedTarget) normalized = { ...normalized, targetId: resolvedTarget };
          else { const { targetId: _dropped, ...rest } = normalized; normalized = rest; }
        }
        if (Number.isFinite(normalized.at)) {
          const at = clampTime(normalized.at, sceneStart);
          if (at < sceneEnd) normalized = { ...normalized, at };
          else return null;
        }
        return normalized;
      }).filter(Boolean);
      return {
        ...scene,
        id: asId(scene.id),
        characters: sceneCharacters,
        speakerId,
        environment: resolvedEnvironment,
        props: Array.isArray(resolvedProps) ? [...sceneTargets] : resolvedProps,
        actions: (() => {
          // Characters must act. When the model returns an empty action list the
          // scene would render as a frozen statue with a moving camera, so stage
          // a deterministic, varied default performance for the speaker.
          if (Array.isArray(resolvedActions) && resolvedActions.length > 0) return resolvedActions;
          const performer = speakerId || (Array.isArray(sceneCharacters) ? sceneCharacters[0] : null) || [...registeredCharacterIds][0];
          if (!performer || !registeredCharacterIds.has(performer)) return resolvedActions;
          const stage = DEFAULT_STAGE_ACTIONS[indexInScene % DEFAULT_STAGE_ACTIONS.length];
          const duration = sceneEnd - sceneStart;
          const actionStart = sceneStart + duration * 0.08;
          const actionEnd = Math.min(sceneEnd - 0.05, sceneStart + duration * 0.92);
          if (actionEnd <= actionStart) return resolvedActions;
          if (stage === 'point' && Array.isArray(resolvedProps) && resolvedProps.length) {
            return [{ characterId: performer, type: 'point', targetId: resolvedProps[0], start: actionStart, end: actionEnd }];
          }
          return [{ characterId: performer, type: stage, start: actionStart, end: actionEnd }];
        })(),
        dialogue: Array.isArray(scene.dialogue) ? scene.dialogue.map(line => isObject(line)
          ? { ...line, characterId: asId(line.characterId) }
          : line) : scene.dialogue,
        wardrobe: Array.isArray(scene.wardrobe) ? scene.wardrobe.map(change => {
          if (!isObject(change)) return change;
          const normalized = { ...change, characterId: asId(change.characterId) };
          if (normalized.outfitColor !== undefined) {
            const color = normalizeHexColor(normalized.outfitColor);
            if (color) normalized.outfitColor = color; else delete normalized.outfitColor;
          }
          return normalized;
        }) : scene.wardrobe,
        camera,
        lighting: normalizeEnum(scene.lighting, plan.version === 2 ? V2_LIGHTING : LIGHTING, LIGHTING_ALIASES, 'daylight', 'Lighting'),
        transition: normalizeEnum(scene.transition, TRANSITIONS, TRANSITION_ALIASES, 'cut', 'Transition'),
        effects: normalizedEffects,
        captions: (Array.isArray(scene.captions) ? scene.captions : []).map(caption => {
          if (!isObject(caption)) return caption;
          const start = clampTime(caption.start, sceneStart);
          const end = clampTime(caption.end, sceneEnd);
          if (Number.isFinite(start) && Number.isFinite(end) && end > start) return { ...caption, start, end };
          return null;
        }).filter(Boolean),
        soundEffects: normalizedSoundEffects,
      };
  });
  return {
    ...plan,
    version,
    characters: normalizeCharacters(plan.characters),
    assets: [...normalizeAssets(plan.assets), ...pendingAssets],
    scenes: normalizedScenes,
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
      if (action.heading !== undefined && (!isFiniteNumber(action.heading) || action.heading < -360 || action.heading > 360)) fail(`Scene ${scene.id} action heading must be between -360 and 360 degrees.`);
    }
    if (scene.wardrobe !== undefined && !Array.isArray(scene.wardrobe)) fail(`Scene ${scene.id} wardrobe must be an array.`);
    if (Array.isArray(scene.wardrobe)) {
      const wardrobeIds = new Set();
      for (const change of scene.wardrobe) {
        if (!isObject(change) || !characterIds.has(change.characterId)) fail(`Scene ${scene.id} wardrobe references an unknown character.`);
        if (wardrobeIds.has(change.characterId)) fail(`Scene ${scene.id} wardrobe lists ${change.characterId} twice.`);
        wardrobeIds.add(change.characterId);
        if (!scene.characters.includes(change.characterId)) fail(`Scene ${scene.id} wardrobe entry ${change.characterId} does not participate in the scene.`);
        if (change.outfit !== undefined && !(plan.version === 2 ? V2_OUTFITS : LEGACY_OUTFITS).has(String(change.outfit).toLowerCase())) fail(`Scene ${scene.id} wardrobe outfit is unsupported for scene-plan v${plan.version}.`);
        if (change.outfitColor !== undefined && (typeof change.outfitColor !== 'string' || !/^#[0-9a-f]{6}$/i.test(change.outfitColor))) fail(`Scene ${scene.id} wardrobe outfitColor must be a six-digit hex colour.`);
      }
    }
    if (!isObject(scene.camera) || !Array.isArray(scene.camera.position) || scene.camera.position.length !== 3 || !scene.camera.position.every(isFiniteNumber) || !Array.isArray(scene.camera.lookAt) || scene.camera.lookAt.length !== 3 || !scene.camera.lookAt.every(isFiniteNumber)) {
      fail(`Scene ${scene.id} camera needs finite position and lookAt vectors.`);
    }
    if (scene.camera.shot !== undefined && !CAMERA_SHOTS.has(scene.camera.shot)) fail(`Scene ${scene.id} has an unsupported camera shot type.`);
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
