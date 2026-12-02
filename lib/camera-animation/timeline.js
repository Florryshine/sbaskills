// Deterministic camera timeline for the SBA Camera-Directed Animation engine.
// This module has no AI, network, rendering-service, or browser dependency.

export const DEFAULT_CAMERA_KEYFRAMES = Object.freeze([
  { time: 0, angle: -0.18, radius: 7.1, height: 2.45, focal: 1.02, label: 'Wide establishing shot' },
  { time: 4, angle: 0.72, radius: 5.4, height: 2.45, focal: 1.35, label: 'Three-quarter orbit' },
  { time: 8, angle: 1.28, radius: 7.1, height: 3.1, focal: 1.02, label: 'High-angle classroom view' },
  { time: 12, angle: -0.82, radius: 7.1, height: 2.45, focal: 1.02, label: 'Side profile shot' },
  { time: 16, angle: 0.08, radius: 7.1, height: 2.45, focal: 1.02, label: 'Return to hero angle' },
  { time: 20, angle: 0.08, radius: 7.1, height: 2.45, focal: 1.02, label: 'Hero hold' },
]);

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const smoothstep = (value) => {
  const t = clamp(value, 0, 1);
  return t * t * (3 - 2 * t);
};

export function validateCameraKeyframes(keyframes) {
  if (!Array.isArray(keyframes) || keyframes.length < 2) {
    return { valid: false, error: 'At least two camera keyframes are required.' };
  }

  for (let index = 0; index < keyframes.length; index += 1) {
    const frame = keyframes[index];
    if (!frame || !Number.isFinite(frame.time) || frame.time < 0) {
      return { valid: false, error: `Keyframe ${index + 1} has an invalid time.` };
    }
    if (index > 0 && frame.time <= keyframes[index - 1].time) {
      return { valid: false, error: 'Camera keyframe times must be strictly increasing.' };
    }
    for (const field of ['angle', 'radius', 'height', 'focal']) {
      if (!Number.isFinite(frame[field])) {
        return { valid: false, error: `Keyframe ${index + 1} has an invalid ${field}.` };
      }
    }
    if (frame.radius <= 0 || frame.focal <= 0) {
      return { valid: false, error: 'Camera radius and focal scale must be greater than zero.' };
    }
  }

  return { valid: true, error: null };
}

export function getCameraShotIndex(seconds, keyframes = DEFAULT_CAMERA_KEYFRAMES) {
  const safeTime = Math.max(0, Number(seconds) || 0);
  let index = 0;
  for (let cursor = 1; cursor < keyframes.length; cursor += 1) {
    if (safeTime < keyframes[cursor].time) break;
    index = cursor;
  }
  return Math.min(index, keyframes.length - 2);
}

export function sampleCameraPose(seconds, keyframes = DEFAULT_CAMERA_KEYFRAMES) {
  const validation = validateCameraKeyframes(keyframes);
  if (!validation.valid) throw new Error(validation.error);

  const safeTime = Math.max(0, Number(seconds) || 0);
  const first = keyframes[0];
  const last = keyframes[keyframes.length - 1];

  if (safeTime <= first.time) return { ...first };
  if (safeTime >= last.time) return { ...last };

  const index = getCameraShotIndex(safeTime, keyframes);
  const from = keyframes[index];
  const to = keyframes[index + 1];
  const progress = smoothstep((safeTime - from.time) / (to.time - from.time));

  return {
    time: safeTime,
    angle: from.angle + (to.angle - from.angle) * progress,
    radius: from.radius + (to.radius - from.radius) * progress,
    height: from.height + (to.height - from.height) * progress,
    focal: from.focal + (to.focal - from.focal) * progress,
    label: progress < 0.5 ? from.label : to.label,
  };
}
