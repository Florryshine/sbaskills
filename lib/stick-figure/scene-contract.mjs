export const STICK_FIGURE_ENGINE_ID = 'stick-figure';
export const STICK_FIGURE_VERSION = 1;
export const STICK_FIGURE_ENVIRONMENTS = Object.freeze(['deck','classroom','laboratory','hospital','office','home','city','street','farm','gym','library','restaurant','museum','space','nature','park','beach','underground','night','stage','underwater','abstract']);
export const STICK_FIGURE_POSES = Object.freeze(['idle','walk','run','jump','point','think','hands-up','celebrate','sit','fall','hold','talk','dance','wave','shrug','cheer','throw','push','carry','read','write','phone','listen','sleep','dodge']);
export const STICK_FIGURE_EXPRESSIONS = Object.freeze(['neutral','happy','curious','surprised','worried','angry','sad','focused','laughing','excited','confused','proud','shocked','smug','tired']);
const ASPECTS = ['9:16'];
const INPUT_MODES = ['topic','question','story','script','explanation'];
const TRANSITIONS = ['cut','whip','fade','impact'];
const HATS = ['none','bandana','sailor','captain'];
const PROPS = ['book','ball','table','chair','barrel','crate','ship','microscope','flask','blackboard','phone','laptop','lamp','plant','box','sign','sun','cloud','clock','calendar','brain','heart','bed','trophy','flag'];

const fail = message => { throw new TypeError(message); };
const text = (value, label, max) => {
  if (typeof value !== 'string' || !value.trim() || value.length > max) fail(label + ' must be a non-empty string up to ' + max + ' characters.');
  return value.trim();
};
const finite = (value, label, min, max) => {
  const n = Number(value);
  if (!Number.isFinite(n) || n < min || n > max) fail(label + ' must be between ' + min + ' and ' + max + '.');
  return n;
};
// Scene-plan coordinates are model-authored layout hints, not user data. Keep
// plausible out-of-frame values from killing an otherwise valid animation;
// clamp them to the visible canvas and use a safe default for non-numeric data.
const bounded = (value, fallback, min, max) => {
  const n = Number(value ?? fallback);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
};
const hex = value => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);

export function validateStickFigureRequest(input = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) fail('Request must be an object.');
  const inputMode = INPUT_MODES.includes(input.inputMode) ? input.inputMode : 'topic';
  const topic = text(input.topic, 'Topic or source script', 12000);
  const durationSeconds = finite(input.durationSeconds ?? 45, 'Duration', 20, 120);
  if (!Number.isInteger(durationSeconds)) fail('Duration must be a whole number of seconds.');
  if (input.aspectRatio !== undefined && !ASPECTS.includes(input.aspectRatio)) fail('Stick Figure v1 currently supports vertical 9:16 output only.');
  const aspectRatio = '9:16';
  const resolution = ['720p','1080p'].includes(input.resolution) ? input.resolution : '1080p';
  const fps = input.fps === undefined ? 30 : finite(input.fps, 'FPS', 30, 30);
  return Object.freeze({
    inputMode, topic, durationSeconds, aspectRatio, resolution, fps,
    audience: text(input.audience || 'Nigerian secondary-school students', 'Audience', 160),
    visualStyle: text(input.visualStyle || 'bright, expressive hand-drawn stick-figure cartoon', 'Visual style', 160),
    voiceId: ['host_a','host_b'].includes(input.voiceId) ? input.voiceId : 'host_a',
    knowledgeAssetId: typeof input.knowledgeAssetId === 'string' && input.knowledgeAssetId.trim() ? input.knowledgeAssetId.trim() : null,
    autoPublish: input.autoPublish === true,
  });
}

export function estimateStickFigureNarrationDuration(value, wordsPerMinute = 150) {
  const count = String(value || '').trim().split(/\s+/u).filter(Boolean).length;
  return count ? count / Math.max(90, Math.min(220, Number(wordsPerMinute) || 150)) * 60 : 0;
}

export function validateStickFigureScript(value, requestedDurationSeconds) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail('Generated script must be a JSON object.');
  const title = text(value.title, 'Script title', 140);
  const hook = text(value.hook, 'Script hook', 800);
  const narration = text(value.narration, 'Script narration', 16000);
  if (!Array.isArray(value.beats) || value.beats.length < 4 || value.beats.length > 24) fail('Script must contain 4–24 visual beats.');
  const beats = value.beats.map((beat, index) => ({
    id: text(beat?.id, 'Beat ' + (index + 1) + ' id', 60),
    narration: text(beat?.narration, 'Beat ' + (index + 1) + ' narration', 900),
    visualIntent: text(beat?.visualIntent, 'Beat ' + (index + 1) + ' visual intent', 500),
  }));
  const joined = beats.map(beat => beat.narration).join(' ').replace(/\s+/g,' ').trim();
  if (joined.toLowerCase() !== narration.toLowerCase()) fail('Beat narration must reproduce the full script in order without adding or omitting words.');
  const estimatedDurationSeconds = estimateStickFigureNarrationDuration(narration);
  if (estimatedDurationSeconds > requestedDurationSeconds * 1.2) fail('Narration is longer than the requested runtime.');
  return Object.freeze({ title, hook, narration, beats, factualNotes: Array.isArray(value.factualNotes) ? value.factualNotes.slice(0,12).map(x=>String(x).slice(0,500)) : [], estimatedDurationSeconds, wordCount: narration.split(/\s+/u).length });
}

export function validateStickFigureScenePlan(value, request, script) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail('Scene plan must be an object.');
  if (value.version !== STICK_FIGURE_VERSION) fail('Unsupported Stick Figure scene-plan version.');
  const title = text(value.title, 'Scene-plan title', 140);
  if (title !== script.title) fail('Scene-plan title must match the approved script.');
  if (value.aspectRatio !== request.aspectRatio || value.fps !== request.fps) fail('Scene-plan output settings must match the request.');
  const characters = Array.isArray(value.characters) ? value.characters : [];
  if (characters.length < 1 || characters.length > 6) fail('Scene plan must contain 1–6 reusable characters.');
  const ids = new Set();
  const cleanCharacters = characters.map((c, i) => {
    const id = text(c?.id, 'Character ' + (i+1) + ' id', 48);
    if (ids.has(id)) fail('Duplicate character id: ' + id);
    ids.add(id);
    return { id, name: text(c.name, 'Character name', 40), color: hex(c.color) ? c.color : '#e0392f', hat: HATS.includes(c.hat) ? c.hat : 'none' };
  });
  if (!Array.isArray(value.scenes) || value.scenes.length !== script.beats.length) fail('Scene count must match the approved visual beats.');
  let cursor = 0;
  const scenes = value.scenes.map((scene, index) => {
    const id = text(scene?.id, 'Scene ' + (index+1) + ' id', 60);
    const start = finite(scene.start, 'Scene start', 0, request.durationSeconds);
    const end = finite(scene.end, 'Scene end', 0, request.durationSeconds);
    if (Math.abs(start - cursor) > 0.08 || end <= start || end - start < 1 || end - start > 12) fail('Scenes must be contiguous and each last 1–12 seconds.');
    cursor = end;
    const narration = text(scene.narration, 'Scene narration', 900);
    if (narration.trim() !== script.beats[index].narration.trim()) fail('Scene narration must exactly match script beat ' + (index+1) + '.');
    const sceneCharacters = Array.isArray(scene.characters) ? scene.characters : [];
    if (sceneCharacters.length > 4) fail('A scene may contain at most four visible characters.');
    const cleanSceneCharacters = sceneCharacters.map((ch, j) => {
      const characterId = text(ch?.characterId, 'Scene character reference', 48);
      if (!ids.has(characterId)) fail('Unknown character reference: ' + characterId);
      const pose = STICK_FIGURE_POSES.includes(ch.pose) ? ch.pose : 'idle';
      const expression = STICK_FIGURE_EXPRESSIONS.includes(ch.expression) ? ch.expression : 'neutral';
      return { characterId, x: bounded(ch.x, 360+j*260, 80, 1000), y: bounded(ch.y, 1600, 700, 1880), scale: bounded(ch.scale, 560, 120, 900), pose, expression, facing: ch.facing === -1 ? -1 : 1, speaking: ch.speaking === true };
    });
    const props = (Array.isArray(scene.props) ? scene.props : []).slice(0,8).map(p => {
      if (!PROPS.includes(p?.type)) fail('Unsupported prop type: ' + p?.type);
      return { type:p.type, x:bounded(p.x,540,0,1080), y:bounded(p.y,1200,0,1920), scale:bounded(p.scale,1,0.2,4), label:typeof p.label==='string'?p.label.slice(0,40):'' };
    });
    return {
      id, start, end, narration, visualIntent: script.beats[index].visualIntent,
      environment: STICK_FIGURE_ENVIRONMENTS.includes(scene.environment) ? scene.environment : 'abstract',
      transition: TRANSITIONS.includes(scene.transition) ? scene.transition : 'cut',
      caption: text(scene.caption || narration.slice(0,50), 'Scene caption', 90),
      camera: { x:bounded(scene.camera?.x,540,0,1080), y:bounded(scene.camera?.y,960,0,1920), zoom:bounded(scene.camera?.zoom,1,0.65,1.5), drift:bounded(scene.camera?.drift,0,-80,80) },
      characters: cleanSceneCharacters, props,
      effects: Array.isArray(scene.effects) ? scene.effects.filter(x=>['sparkle','impact','dust','glow'].includes(x)).slice(0,4) : [],
    };
  });
  if (Math.abs(cursor - script.estimatedDurationSeconds) > Math.max(1.5, script.estimatedDurationSeconds * 0.18)) fail('Scene plan runtime must closely match the narration runtime.');
  const sceneNarration = scenes.map(scene=>scene.narration).join(' ').replace(/\s+/g,' ').trim();
  if (sceneNarration.toLowerCase() !== script.narration.toLowerCase()) fail('Scene narration does not match the complete approved narration.');
  return Object.freeze({ version:1,title,durationSeconds:cursor,aspectRatio:request.aspectRatio,fps:request.fps,characters:cleanCharacters,scenes });
}
