// Deterministic semantic-variety audit and repair for Zach 3D scene plans.
// The audit detects repetitive visual storytelling (same environment family,
// same camera movement/shot, same lighting, static stretches, repeated action
// patterns) and the repair applies safe, seeded enum diversification that never
// touches narration, timing, characters or structural validation.
import { validateZachScenePlan } from './scene-contract.mjs';

const MOVEMENT_ROTATION = ['static', 'push-in', 'pan-right', 'orbit', 'pull-back', 'pan-left', 'handheld'];
const SHOT_ROTATION = ['wide', 'medium', 'close', 'high-angle', 'low-angle', 'over-shoulder'];
const LIGHTING_ROTATION = ['daylight', 'interior', 'sunset', 'dramatic', 'night', 'studio'];

const hashString = value => { let h = 2166136261; for (let i = 0; i < value.length; i++) { h ^= value.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
const makeRng = seed => { let s = seed >>> 0 || 7; return () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; };
const dominantShare = values => {
  if (!values.length) return { value: null, share: 0 };
  const counts = new Map();
  for (const value of values) counts.set(value, (counts.get(value) || 0) + 1);
  const [value, count] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
  return { value, share: count / values.length };
};

export function auditZachPlanVariety(plan) {
  const scenes = plan?.scenes;
  if (!Array.isArray(scenes) || !scenes.length) throw new TypeError('A validated Zach scene plan is required.');
  const findings = [];
  const environmentFamilies = scenes.map(scene => String(scene.environment || ''));
  const movements = scenes.map(scene => scene.camera?.movement || 'static');
  const shots = scenes.map(scene => scene.camera?.shot || null);
  const lighting = scenes.map(scene => scene.lighting || 'daylight');

  const movementShare = dominantShare(movements);
  if (movementShare.share > 0.6 && scenes.length >= 4) {
    findings.push({ severity: 'high', sceneId: null, issue: 'repeated-camera-movement', detail: `${Math.round(movementShare.share * 100)}% of scenes use "${movementShare.value}" movement.` });
  }
  const shotShare = dominantShare(shots.filter(Boolean));
  if (shotShare.share > 0.5 && scenes.length >= 4) {
    findings.push({ severity: 'high', sceneId: null, issue: 'repeated-shot-type', detail: `${Math.round(shotShare.share * 100)}% of scenes use the "${shotShare.value}" shot.` });
  }
  const lightingShare = dominantShare(lighting);
  if (lightingShare.share > 0.7 && scenes.length >= 5) {
    findings.push({ severity: 'medium', sceneId: null, issue: 'repeated-lighting', detail: `${Math.round(lightingShare.share * 100)}% of scenes use "${lightingShare.value}" lighting.` });
  }
  // long runs of the identical environment family read as one unbroken location
  let runStart = 0;
  for (let i = 1; i <= environmentFamilies.length; i++) {
    if (i === environmentFamilies.length || environmentFamilies[i] !== environmentFamilies[runStart]) {
      const runLength = i - runStart;
      if (runLength >= 4 && scenes.length >= 6) {
        findings.push({ severity: 'medium', sceneId: scenes[runStart].id, issue: 'long-environment-run', detail: `${runLength} consecutive scenes share environment "${environmentFamilies[runStart]}".` });
      }
      runStart = i;
    }
  }
  // static stretches: no character action at all for > 8 seconds
  for (const scene of scenes) {
    const activeSeconds = scene.actions
      .filter(action => action.type !== 'idle')
      .reduce((total, action) => total + Math.min(action.end, scene.end) - Math.max(action.start, scene.start), 0);
    const sceneSeconds = scene.end - scene.start;
    if (sceneSeconds >= 8 && activeSeconds < sceneSeconds * 0.35) {
      findings.push({ severity: 'medium', sceneId: scene.id, issue: 'static-stretch', detail: `Scene is ${sceneSeconds.toFixed(0)}s but only ${activeSeconds.toFixed(1)}s of active character action.` });
    }
  }
  // repeated action fingerprints across scenes (same character performing the same action sequence)
  const fingerprints = new Map();
  for (const scene of scenes) {
    const signature = scene.actions
      .filter(action => action.characterId === (scene.speakerId || scene.characters[0]))
      .map(action => action.type).join(',');
    if (!signature) continue;
    fingerprints.set(signature, (fingerprints.get(signature) || 0) + 1);
  }
  const [topSignature, signatureCount] = [...fingerprints.entries()].sort((a, b) => b[1] - a[1])[0] || [null, 0];
  if (signatureCount >= Math.max(3, Math.ceil(scenes.length / 2))) {
    findings.push({ severity: 'medium', sceneId: null, issue: 'repeated-action-pattern', detail: `The lead action pattern "${topSignature}" repeats in ${signatureCount} scenes.` });
  }
  const score = Math.max(0, 1 - findings.reduce((total, finding) => total + (finding.severity === 'high' ? 0.22 : 0.12), 0));
  return { score: Math.round(score * 100) / 100, findings };
}

/**
 * Deterministic variety repair. Only safe enum substitutions are applied —
 * camera movement, camera shot and lighting — so narration, timing, action
 * semantics and validation results are untouched. Returns { plan, applied }.
 */
export function repairZachPlanVariety(plan) {
  const validated = validateZachScenePlan(plan);
  const rng = makeRng(hashString(validated.title || 'zach-plan'));
  const scenes = validated.scenes.map(scene => ({ ...scene }));
  const applied = [];
  if (scenes.length < 3) return { plan: validated, applied };

  const movements = scenes.map(scene => scene.camera?.movement || 'static');
  const movementShare = dominantShare(movements);
  if (movementShare.share > 0.6) {
    scenes.forEach((scene, index) => {
      if ((scene.camera?.movement || 'static') !== movementShare.value) return;
      const replacement = MOVEMENT_ROTATION[(index + Math.floor(rng() * MOVEMENT_ROTATION.length)) % MOVEMENT_ROTATION.length];
      if (replacement === movementShare.value) return;
      scene.camera = { ...scene.camera, movement: replacement };
      applied.push({ sceneId: scene.id, field: 'camera.movement', from: movementShare.value, to: replacement });
    });
  }
  const shots = scenes.map(scene => scene.camera?.shot || null);
  const declaredShots = shots.filter(Boolean);
  const shotShare = dominantShare(declaredShots);
  if (shotShare.share > 0.5 && declaredShots.length >= 3) {
    scenes.forEach((scene, index) => {
      if ((scene.camera?.shot || null) !== shotShare.value) return;
      const replacement = SHOT_ROTATION[(index + Math.floor(rng() * SHOT_ROTATION.length)) % SHOT_ROTATION.length];
      if (replacement === shotShare.value) return;
      scene.camera = { ...scene.camera, shot: replacement };
      applied.push({ sceneId: scene.id, field: 'camera.shot', from: shotShare.value, to: replacement });
    });
  }
  const lighting = scenes.map(scene => scene.lighting || 'daylight');
  const lightingShare = dominantShare(lighting);
  if (lightingShare.share > 0.7) {
    scenes.forEach((scene, index) => {
      if ((scene.lighting || 'daylight') !== lightingShare.value) return;
      // keep the mood coherent: only every other repeated scene is retuned
      if (index % 2 === 0) return;
      const replacement = LIGHTING_ROTATION[(index + Math.floor(rng() * LIGHTING_ROTATION.length)) % LIGHTING_ROTATION.length];
      if (replacement === lightingShare.value) return;
      scene.lighting = replacement;
      applied.push({ sceneId: scene.id, field: 'lighting', from: lightingShare.value, to: replacement });
    });
  }
  if (!applied.length) return { plan: validated, applied };
  const repaired = validateZachScenePlan({ ...validated, scenes });
  return { plan: repaired, applied };
}
