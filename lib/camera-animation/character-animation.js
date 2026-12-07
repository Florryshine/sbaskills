/**
 * SBA Camera Animation — deterministic character animation runtime.
 *
 * Narration is the story clock. The planner (manual now, optional AI in Phase 4)
 * supplies timestamped cues; this module turns those cues into a character pose.
 * No AI/API/network calls are made here.
 */

export const DEFAULT_CHARACTER_CUES = [
  { id: 'intro', start: 0, end: 3.5, action: 'idle', expression: 'curious', intensity: 0.45 },
  { id: 'explain', start: 3.5, end: 7.5, action: 'explain', expression: 'friendly', intensity: 0.8 },
  { id: 'emphasis', start: 7.5, end: 10.5, action: 'emphasize', expression: 'serious', intensity: 0.9 },
  { id: 'point', start: 10.5, end: 14.5, action: 'point', expression: 'confident', intensity: 0.85 },
  { id: 'conclude', start: 14.5, end: 20, action: 'nod', expression: 'friendly', intensity: 0.65 },
];

export const CHARACTER_ACTIONS = Object.freeze([
  'idle', 'explain', 'point', 'emphasize', 'nod', 'look-left',
  'look-right', 'turn-left', 'turn-right', 'wave', 'surprised',
]);

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const smoothstep = (value) => {
  const t = clamp(value, 0, 1);
  return t * t * (3 - 2 * t);
};
const finite = (value, fallback) => Number.isFinite(Number(value)) ? Number(value) : fallback;

export function normalizeCharacterCues(input, duration = Infinity) {
  if (!Array.isArray(input)) return [];
  return input
    .filter((cue) => cue && typeof cue === 'object')
    .map((cue, index) => {
      const start = Math.max(0, finite(cue.start, 0));
      const end = Math.max(start, finite(cue.end, start));
      const action = CHARACTER_ACTIONS.includes(cue.action) ? cue.action : 'idle';
      return {
        id: String(cue.id || `cue-${index + 1}`),
        start,
        end: Math.min(end, Number.isFinite(duration) ? Math.max(0, duration) : end),
        action,
        expression: ['neutral', 'friendly', 'curious', 'serious', 'confident', 'surprised'].includes(cue.expression)
          ? cue.expression : 'neutral',
        intensity: clamp(finite(cue.intensity, 0.7), 0, 1),
        target: typeof cue.target === 'string' ? cue.target : null,
        transition: clamp(finite(cue.transition, 0.22), 0, 1.5),
      };
    })
    .filter((cue) => cue.end > cue.start);
}

function cueWeight(cue, time) {
  if (time < cue.start || time > cue.end) return 0;
  const fade = Math.min(cue.transition, (cue.end - cue.start) / 2);
  if (!fade) return 1;
  const inWeight = fade ? smoothstep((time - cue.start) / fade) : 1;
  const outWeight = fade ? smoothstep((cue.end - time) / fade) : 1;
  return Math.min(inWeight, outWeight) * cue.intensity;
}

/**
 * Return a stable pose for an absolute narration timestamp.
 * Calling this at 24, 30 or 60 fps gives the same pose at the same time.
 */
export function sampleCharacterPose(timeSeconds, inputCues = DEFAULT_CHARACTER_CUES, options = {}) {
  const time = Math.max(0, finite(timeSeconds, 0));
  const cues = normalizeCharacterCues(inputCues, options.duration);
  const seed = finite(options.seed, 0);
  const active = cues
    .map((cue) => ({ cue, weight: cueWeight(cue, time) }))
    .filter(({ weight }) => weight > 0)
    .sort((a, b) => a.cue.start - b.cue.start);

  const breath = Math.sin(time * 2.05 + seed) * 0.018;
  const sway = Math.sin(time * 0.9 + seed * 0.7) * 0.025;
  // Deterministic blink cycle; no random timer, so exported frames are reproducible.
  const blinkCycle = ((time + seed * 0.37) % 3.7 + 3.7) % 3.7;
  const blinkDistance = Math.min(Math.abs(blinkCycle - 0.12), Math.abs(blinkCycle - 3.7));
  const blink = blinkDistance < 0.13 ? 1 - smoothstep(blinkDistance / 0.13) : 0;

  const pose = {
    time,
    breath,
    bodySway: sway,
    headYaw: Math.sin(time * 0.48 + seed) * 0.035,
    headPitch: Math.sin(time * 0.72) * 0.018,
    headRoll: 0,
    armLeft: 0.08,
    armRight: 0.08,
    elbowLeft: 0,
    elbowRight: 0,
    handLeft: 0,
    handRight: 0,
    lookX: 0,
    lookY: 0,
    blink,
    mouthOpen: 0,
    expression: 'neutral',
    action: 'idle',
    activeCueIds: [],
  };

  for (const { cue, weight } of active) {
    const w = weight;
    pose.activeCueIds.push(cue.id);
    pose.action = cue.action;
    pose.expression = cue.expression;
    switch (cue.action) {
      case 'explain':
        pose.armRight = Math.max(pose.armRight, 0.48 * w);
        pose.elbowRight = Math.max(pose.elbowRight, 0.18 * w);
        pose.handRight = Math.max(pose.handRight, 0.12 * w);
        pose.headYaw += 0.08 * w;
        pose.mouthOpen = Math.max(pose.mouthOpen, 0.08 * w);
        break;
      case 'point':
        pose.armRight = Math.max(pose.armRight, 1.05 * w);
        pose.elbowRight = Math.max(pose.elbowRight, 0.35 * w);
        pose.handRight = Math.max(pose.handRight, 0.2 * w);
        pose.lookX = Math.max(pose.lookX, 0.28 * w);
        break;
      case 'emphasize':
        pose.armRight = Math.max(pose.armRight, 0.82 * w);
        pose.armLeft = Math.max(pose.armLeft, 0.48 * w);
        pose.headPitch -= 0.12 * w;
        pose.mouthOpen = Math.max(pose.mouthOpen, 0.14 * w);
        break;
      case 'nod':
        pose.headPitch += Math.sin((time - cue.start) * Math.PI * 3) * 0.16 * w;
        break;
      case 'look-left':
        pose.headYaw -= 0.48 * w;
        pose.lookX -= 0.45 * w;
        break;
      case 'look-right':
        pose.headYaw += 0.48 * w;
        pose.lookX += 0.45 * w;
        break;
      case 'turn-left':
        pose.headYaw -= 0.85 * w;
        pose.bodySway -= 0.12 * w;
        break;
      case 'turn-right':
        pose.headYaw += 0.85 * w;
        pose.bodySway += 0.12 * w;
        break;
      case 'wave':
        pose.armRight = Math.max(pose.armRight, 1.15 * w);
        pose.elbowRight = Math.max(pose.elbowRight, 0.55 * w);
        pose.handRight = Math.max(pose.handRight, Math.sin(time * 8) * 0.35 * w);
        break;
      case 'surprised':
        pose.headPitch -= 0.08 * w;
        pose.armLeft = Math.max(pose.armLeft, 0.45 * w);
        pose.armRight = Math.max(pose.armRight, 0.45 * w);
        pose.mouthOpen = Math.max(pose.mouthOpen, 0.22 * w);
        break;
      default:
        break;
    }
  }

  // Facial expression is represented as normalized controls so 2D and 3D rigs
  // can interpret it differently without changing the narration cue format.
  const expressionValues = {
    neutral: { smile: 0, brow: 0, eyeWide: 0 },
    friendly: { smile: 0.7, brow: 0.05, eyeWide: 0.05 },
    curious: { smile: 0.1, brow: 0.45, eyeWide: 0.18 },
    serious: { smile: -0.15, brow: -0.35, eyeWide: -0.05 },
    confident: { smile: 0.35, brow: 0.2, eyeWide: 0 },
    surprised: { smile: 0, brow: 0.65, eyeWide: 0.65 },
  };
  Object.assign(pose, expressionValues[pose.expression] || expressionValues.neutral);
  return pose;
}

/**
 * Apply a sampled pose to a rig through an explicit bone/morph map.
 * This deliberately has no Three.js import: any GLTF/Three.js rig can be
 * supplied by the viewer, while this deterministic animation core stays testable.
 *
 * rig = {
 *   bones: { head, neck, spine, leftUpperArm, rightUpperArm, leftForearm, rightForearm },
 *   morphTargets: { blinkLeft, blinkRight, smile, mouthOpen, browUp, eyeWide }
 * }
 */
export function applyCharacterPoseToRig(rig, pose, mapping = {}) {
  if (!rig || !pose) return false;
  const bones = rig.bones || {};
  const morphs = rig.morphTargets || {};
  const boneMap = {
    head: 'head', neck: 'neck', spine: 'spine',
    leftUpperArm: 'leftUpperArm', rightUpperArm: 'rightUpperArm',
    leftForearm: 'leftForearm', rightForearm: 'rightForearm',
  };
  const morphMap = {
    blinkLeft: 'blinkLeft', blinkRight: 'blinkRight', smile: 'smile',
    mouthOpen: 'mouthOpen', browUp: 'browUp', eyeWide: 'eyeWide',
  };
  const rotations = {
    head: [pose.headPitch, pose.headYaw, pose.headRoll],
    neck: [pose.headPitch * 0.35, pose.headYaw * 0.35, 0],
    spine: [0, pose.bodySway, 0],
    leftUpperArm: [0, 0, pose.armLeft],
    rightUpperArm: [0, 0, -pose.armRight],
    leftForearm: [0, 0, pose.elbowLeft],
    rightForearm: [0, 0, -pose.elbowRight],
  };

  for (const [key, values] of Object.entries(rotations)) {
    const bone = bones[mapping[boneMap[key]] || boneMap[key]];
    if (!bone?.rotation) continue;
    bone.rotation.x = finite(values[0], 0);
    bone.rotation.y = finite(values[1], 0);
    bone.rotation.z = finite(values[2], 0);
  }
  const values = {
    blinkLeft: pose.blink, blinkRight: pose.blink,
    smile: clamp((pose.smile + 1) / 2, 0, 1),
    mouthOpen: clamp(pose.mouthOpen, 0, 1),
    browUp: clamp((pose.brow + 1) / 2, 0, 1),
    eyeWide: clamp((pose.eyeWide + 1) / 2, 0, 1),
  };
  for (const [key, value] of Object.entries(values)) {
    const target = morphs[mapping[morphMap[key]] || morphMap[key]];
    if (target && typeof target === 'object' && 'value' in target) target.value = value;
    else if (typeof target === 'function') target(value);
  }
  return true;
}
