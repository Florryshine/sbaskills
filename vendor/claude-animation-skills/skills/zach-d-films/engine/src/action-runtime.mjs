const SUPPORTED = new Set([
  'idle', 'walk', 'run', 'turn', 'look', 'point', 'wave', 'sit', 'stand',
  'fall', 'jump', 'react', 'hold', 'pickup', 'throw', 'push', 'pull',
  'defend', 'block', 'punch', 'kick', 'fight', 'talk', 'gesture', 'lift',
]);
const clamp = (n, min = 0, max = 1) => Math.min(max, Math.max(min, n));
const smooth = t => { t = clamp(t); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;
const vec = (x = 0, y = 0, z = 0) => [x, y, z];

export function evaluateZachCharacterState(actions, characterId, timestamp) {
  if (!Number.isFinite(timestamp) || timestamp < 0) throw new TypeError('Animation timestamp must be a finite non-negative number.');
  if (!Array.isArray(actions)) throw new TypeError('Character actions must be an array.');
  const own = actions.filter(action => action?.characterId === characterId);
  for (const action of own) {
    if (!SUPPORTED.has(action.type)) throw new TypeError(`Unsupported action: ${action.type}.`);
    if (!Number.isFinite(action.start) || !Number.isFinite(action.end) || action.start < 0 || action.end <= action.start) {
      throw new TypeError('Action timing is invalid.');
    }
  }

  const pose = {};
  const position = vec();
  let rotationY = 0;
  let mouth = 0;
  let expression = 'neutral';
  const active = own.filter(action => timestamp >= action.start && timestamp <= action.end);
  const progress = action => clamp((timestamp - action.start) / (action.end - action.start));
  const persistent = own.filter(action => timestamp > action.end && ['sit', 'fall', 'hold'].includes(action.type)).sort((a, b) => a.start - b.start).at(-1);
  const stoodAfter = persistent && own.some(action => action.type === 'stand' && action.start >= persistent.end && timestamp >= action.start);
  if (persistent && !stoodAfter) {
    if (persistent.type === 'sit') {
      put('lHip', vec(-1.1)); put('rHip', vec(-1.1)); put('lKn', vec(1.25)); put('rKn', vec(1.25));
    } else if (persistent.type === 'fall') {
      pose.drop = -0.45; put('lSh', vec(-1.2, 0, 0.5)); put('rSh', vec(-1.2, 0, -0.5)); expression = 'afraid';
    } else if (persistent.type === 'hold') {
      put('lSh', vec(-0.8, 0, 0.35)); put('rSh', vec(-0.8, 0, -0.35));
    }
  }
  for (const action of own) {
    if (timestamp <= action.end) continue;
    if (action.type === 'walk') position[0] += 1.35;
    else if (action.type === 'run') position[0] += 2.8;
    else if (action.type === 'push') position[0] += 0.35;
    else if (action.type === 'pull') position[0] -= 0.25;
    else if (action.type === 'turn') rotationY = Math.PI / 2;
  }
  const put = (joint, value) => { pose[joint] = value; };

  for (const action of active) {
    const p = progress(action);
    const phase = (timestamp - action.start) * (action.type === 'run' ? 12 : 7);
    const swing = Math.sin(phase);
    switch (action.type) {
      case 'walk':
      case 'run': {
        const speed = action.type === 'run' ? 2.8 : 1.35;
        position[0] += p * speed;
        put('lHip', vec(swing * 0.48));
        put('rHip', vec(-swing * 0.48));
        put('lKn', vec(Math.max(0, -swing) * 0.72));
        put('rKn', vec(Math.max(0, swing) * 0.72));
        put('lSh', vec(-swing * 0.22, 0, 0.08));
        put('rSh', vec(swing * 0.22, 0, -0.08));
        break;
      }
      case 'turn': rotationY = mix(0, Math.PI / 2, smooth(p)); break;
      case 'look': put('head', vec(-0.12, 0, 0)); break;
      case 'point':
        put('rSh', vec(-0.9, 0, -0.2)); put('rEl', vec(0, 0, -0.15)); expression = 'focused'; break;
      case 'wave':
        put('rSh', vec(-1.8, 0, -0.25)); put('rEl', vec(0, 0, -0.9 + Math.sin(phase * 1.4) * 0.25)); expression = 'happy'; break;
      case 'sit':
        put('lHip', vec(-1.15)); put('rHip', vec(-1.15)); put('lKn', vec(1.2)); put('rKn', vec(1.2)); pose.drop = -0.28; break;
      case 'fall':
        put('pelvis', vec(0, 0, -smooth(p) * 0.9)); pose.drop = -smooth(p) * 0.48; put('lSh', vec(-1.1, 0, -0.7)); put('rSh', vec(-1.1, 0, 0.7)); expression = 'afraid'; break;
      case 'jump':
        pose.drop = Math.sin(p * Math.PI) * 1.15; put('lSh', vec(-1.2)); put('rSh', vec(-1.2)); /* vertical travel is applied through the rig pelvis drop */ break;
      case 'react':
        put('lSh', vec(-1.6, 0, 0.5)); put('rSh', vec(-1.6, 0, -0.5)); put('head', vec(-0.18)); expression = 'surprised'; break;
      case 'hold':
        put('rSh', vec(-0.8)); put('rEl', vec(0, 0, -0.5)); break;
      case 'pickup':
        put('pelvis', vec(0, 0, -0.45 * Math.sin(p * Math.PI))); put('lHip', vec(-0.35)); put('rHip', vec(-0.35)); put('rSh', vec(-0.8)); break;
      case 'throw':
        put('rSh', vec(-1.7 + p * 1.5, 0, -0.5)); put('rEl', vec(-0.5 + p)); rotationY = -0.2 + p * 0.4; break;
      case 'push':
        put('lSh', vec(-1.1, 0, 0.2)); put('rSh', vec(-1.1, 0, -0.2)); put('lEl', vec(-0.5)); put('rEl', vec(-0.5)); position[0] += p * 0.35; break;
      case 'pull':
        put('lSh', vec(-0.6, 0, 0.5)); put('rSh', vec(-0.6, 0, -0.5)); put('lEl', vec(-1)); put('rEl', vec(-1)); position[0] -= p * 0.25; break;
      case 'defend':
      case 'block':
        put('lSh', vec(-1.4, 0, 0.6)); put('rSh', vec(-1.4, 0, -0.6)); expression = 'afraid'; break;
      case 'punch':
        put('rSh', vec(-1.65, 0, -0.12)); put('rEl', vec(-0.1)); put('spine', vec(0, -0.12, 0)); position[0] += p * 0.12; expression = 'strained'; break;
      case 'kick':
        put('rHip', vec(-0.9, 0, -0.18)); put('rKn', vec(0.25)); put('lSh', vec(-0.8, 0, 0.3)); put('rSh', vec(-0.8, 0, -0.3)); expression = 'strained'; break;
      case 'fight':
        put('rSh', vec(-1.2 - Math.max(0, swing) * 0.5, 0, -0.3)); put('lSh', vec(-1.2 - Math.max(0, -swing) * 0.5, 0, 0.3));
        put('rEl', vec(-0.35)); put('lEl', vec(-0.35)); put('spine', vec(0, Math.sin(phase) * 0.12, 0)); expression = 'strained'; break;
      case 'talk':
        mouth = Math.max(mouth, 0.15 + Math.abs(Math.sin((timestamp - action.start) * 11)) * 0.65); break;
      case 'gesture':
        put('rSh', vec(-1.0, 0, -0.35 + Math.sin(phase) * 0.15)); expression = 'confident'; break;
      case 'lift':
        put('lSh', vec(-1.45, 0, 0.35)); put('rSh', vec(-1.45, 0, -0.35)); put('lEl', vec(-0.2)); put('rEl', vec(-0.2)); expression = 'strained'; break;
      case 'stand':
      case 'idle':
        break;
    }
  }
  if (!active.length) {
    const idlePhase = timestamp * 1.6;
    put('spine', vec(Math.sin(idlePhase) * 0.012));
    put('head', vec(Math.sin(idlePhase * 0.7) * 0.018));
  }
  return Object.freeze({ position, rotationY, pose, mouth, expression });
}
