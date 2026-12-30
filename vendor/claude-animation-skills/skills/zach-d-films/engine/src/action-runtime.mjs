// Zach 3D declarative action runtime.
// Pure data-in / state-out per character per timestamp so renders stay deterministic
// and can safely start mid-shot. No code is ever executed from plan data.
const SUPPORTED = new Set([
  'idle', 'walk', 'run', 'turn', 'look', 'point', 'wave', 'sit', 'stand',
  'fall', 'jump', 'react', 'hold', 'pickup', 'throw', 'push', 'pull',
  'defend', 'block', 'punch', 'kick', 'fight', 'talk', 'gesture', 'lift',
  // Extended vocabulary (still pure data): expressive, everyday and choreography actions.
  'dance', 'climb', 'crawl', 'listen', 'carry', 'drop', 'catch', 'open', 'close',
  'hug', 'handshake', 'dodge', 'getup', 'laugh', 'cry', 'nod', 'shake-head',
  'drink', 'read', 'write', 'type', 'phone', 'think', 'shrug', 'cheer', 'sneak', 'land',
]);
const clamp = (n, min = 0, max = 1) => Math.min(max, Math.max(min, n));
const smooth = t => { t = clamp(t); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;
const vec = (x = 0, y = 0, z = 0) => [x, y, z];
const LEGACY_WALK_HEADING = Math.PI / 2; // historical plans walked along +X without turning.
const STRIDE = { walk: 0.62, run: 0.95, sneak: 0.5 };

const headingRadians = value => (Number.isFinite(value) ? (value * Math.PI / 180) : null);

export function evaluateZachCharacterState(actions, characterId, timestamp) {
  if (!Number.isFinite(timestamp) || timestamp < 0) throw new TypeError('Animation timestamp must be a finite non-negative number.');
  if (!Array.isArray(actions)) throw new TypeError('Character actions must be an array.');
  const own = actions.filter(action => action?.characterId === characterId);
  for (const action of own) {
    if (!SUPPORTED.has(action.type)) throw new TypeError(`Unsupported action: ${action.type}.`);
    if (!Number.isFinite(action.start) || !Number.isFinite(action.end) || action.start < 0 || action.end <= action.start) {
      throw new TypeError('Action timing is invalid.');
    }
    if (action.heading !== undefined && (!Number.isFinite(action.heading) || action.heading < -360 || action.heading > 360)) {
      throw new TypeError('Action heading must be a bounded number of degrees.');
    }
  }

  const pose = {};
  const put = (joint, value) => { pose[joint] = value; };
  const position = vec();
  let rotationY = null; // null keeps the historical facing until an action turns the character.
  let mouth = 0;
  let expression = 'neutral';
  const active = own.filter(action => timestamp >= action.start && timestamp <= action.end);
  const progress = action => clamp((timestamp - action.start) / (action.end - action.start));
  const travelled = new Map(); // per-action distance already walked, for stride-synced cycles.

  // ---- persistent states: sit / fall / hold / carry survive their window ----
  const persistent = own.filter(action => timestamp > action.end && ['sit', 'fall', 'hold', 'carry'].includes(action.type)).sort((a, b) => a.start - b.start).at(-1);
  const stoodAfter = persistent && own.some(action => action.type === 'stand' && action.start >= persistent.end && timestamp >= action.start);
  if (persistent && !stoodAfter) {
    if (persistent.type === 'sit') {
      put('lHip', vec(-1.1)); put('rHip', vec(-1.1)); put('lKn', vec(1.25)); put('rKn', vec(1.25));
    } else if (persistent.type === 'fall') {
      pose.drop = -0.45; put('lSh', vec(-1.2, 0, 0.5)); put('rSh', vec(-1.2, 0, -0.5)); expression = 'afraid';
    } else if (persistent.type === 'hold' || persistent.type === 'carry') {
      put('lSh', vec(-0.8, 0, 0.35)); put('rSh', vec(-0.8, 0, -0.35));
    }
  }

  // ---- completed locomotion is permanent displacement ----
  for (const action of own) {
    if (timestamp <= action.end) continue;
    const heading = headingRadians(action.heading);
    if (action.type === 'walk' || action.type === 'sneak') addDisplacement(position, heading ?? LEGACY_WALK_HEADING, 1.35);
    else if (action.type === 'run') addDisplacement(position, heading ?? LEGACY_WALK_HEADING, 2.8);
    else if (action.type === 'push') position[0] += 0.35;
    else if (action.type === 'pull') position[0] -= 0.25;
    else if (action.type === 'turn' && heading !== null) rotationY = heading;
    else if (action.type === 'turn') rotationY = Math.PI / 2;
  }

  // ---- active actions ----
  for (const action of active) {
    const p = progress(action);
    const heading = headingRadians(action.heading);
    switch (action.type) {
      case 'walk':
      case 'sneak': {
        const speed = action.type === 'sneak' ? 0.55 : 1.35;
        addDisplacement(position, heading ?? LEGACY_WALK_HEADING, p * speed);
        if (heading !== null) rotationY = heading;
        const stride = STRIDE[action.type];
        const cycle = (p * speed) / stride * Math.PI;
        const swing = Math.sin(cycle);
        put('lHip', vec(swing * 0.5)); put('rHip', vec(-swing * 0.5));
        put('lKn', vec(Math.max(0, -swing) * 0.75)); put('rKn', vec(Math.max(0, swing) * 0.75));
        put('lSh', vec(-swing * 0.24, 0, 0.08)); put('rSh', vec(swing * 0.24, 0, -0.08));
        put('lEl', vec(0, 0, -0.25)); put('rEl', vec(0, 0, -0.25));
        pose.drop = -0.018 - Math.abs(Math.sin(cycle)) * 0.022;
        put('spine', vec(action.type === 'sneak' ? 0.3 : 0.04));
        if (action.type === 'sneak') { pose.drop -= 0.22; put('lKn', vec(0.6)); put('rKn', vec(0.6)); }
        break;
      }
      case 'run': {
        const speed = 2.8;
        addDisplacement(position, heading ?? LEGACY_WALK_HEADING, p * speed);
        if (heading !== null) rotationY = heading;
        const cycle = (p * speed) / STRIDE.run * Math.PI;
        const swing = Math.sin(cycle);
        put('lHip', vec(-0.35 + swing * 0.7)); put('rHip', vec(-0.35 - swing * 0.7));
        put('lKn', vec(Math.max(0.35, -swing) * 1.15)); put('rKn', vec(Math.max(0.35, swing) * 1.15));
        put('lSh', vec(-swing * 0.7 - 0.35, 0, 0.18)); put('rSh', vec(swing * 0.7 - 0.35, 0, -0.18));
        put('lEl', vec(0, 0, -0.9)); put('rEl', vec(0, 0, -0.9));
        put('spine', vec(0.16));
        pose.drop = -0.03 - Math.abs(Math.sin(cycle)) * 0.045;
        expression = 'strained';
        break;
      }
      case 'turn': {
        const target = heading ?? Math.PI / 2;
        const from = currentFacing(own, action.start);
        rotationY = mix(from, target, smooth(p));
        break;
      }
      case 'look': put('head', vec(-0.14, 0, 0)); expression = 'curious'; break;
      case 'point':
        put('rSh', vec(-0.9, 0, -0.2)); put('rEl', vec(0, 0, -0.15)); expression = 'focused'; break;
      case 'wave':
        put('rSh', vec(-1.8, 0, -0.25)); put('rEl', vec(0, 0, -0.9 + Math.sin((timestamp - action.start) * 6) * 0.25)); expression = 'happy'; break;
      case 'sit':
        put('lHip', vec(-1.15)); put('rHip', vec(-1.15)); put('lKn', vec(1.2)); put('rKn', vec(1.2));
        pose.drop = mix(0, -0.28, smooth(Math.min(1, p * 2.2))); break;
      case 'fall':
        put('pelvis', vec(0, 0, -smooth(p) * 0.9)); pose.drop = -smooth(p) * 0.48; put('lSh', vec(-1.1, 0, -0.7)); put('rSh', vec(-1.1, 0, 0.7)); expression = 'afraid'; break;
      case 'getup': {
        const rise = smooth(p);
        pose.drop = mix(-0.45, 0, rise);
        put('lSh', vec(mix(-1.2, -0.4, rise), 0, mix(0.5, 0.1, rise))); put('rSh', vec(mix(-1.2, -0.4, rise), 0, mix(-0.5, -0.1, rise)));
        put('lHip', vec(mix(-0.4, -0.1, rise))); put('rHip', vec(mix(-0.4, -0.1, rise)));
        put('lKn', vec(mix(0.9, 0.15, rise))); put('rKn', vec(mix(0.9, 0.15, rise)));
        expression = 'strained';
        break;
      }
      case 'jump':
        pose.drop = Math.sin(p * Math.PI) * 1.15;
        put('lSh', vec(-1.2)); put('rSh', vec(-1.2));
        put('lKn', vec(Math.sin(p * Math.PI) * 0.7)); put('rKn', vec(Math.sin(p * Math.PI) * 0.7));
        break;
      case 'land': {
        const recover = smooth(p);
        pose.drop = -Math.sin(Math.min(1, p * 1.6) * Math.PI) * 0.22 * (1 - recover * 0.4);
        put('lKn', vec(0.55 * (1 - recover))); put('rKn', vec(0.55 * (1 - recover)));
        put('lHip', vec(-0.35 * (1 - recover))); put('rHip', vec(-0.35 * (1 - recover)));
        expression = 'strained';
        break;
      }
      case 'react':
        put('lSh', vec(-1.6, 0, 0.5)); put('rSh', vec(-1.6, 0, -0.5)); put('head', vec(-0.18)); expression = 'surprised'; break;
      case 'hold':
        put('rSh', vec(-0.8)); put('rEl', vec(0, 0, -0.5)); break;
      case 'carry':
        put('lSh', vec(-0.75, 0, 0.28)); put('rSh', vec(-0.75, 0, -0.28));
        put('lEl', vec(0, 0, -0.35)); put('rEl', vec(0, 0, -0.35)); break;
      case 'pickup':
        put('pelvis', vec(0, 0, -0.45 * Math.sin(p * Math.PI))); put('lHip', vec(-0.35)); put('rHip', vec(-0.35)); put('rSh', vec(-0.8)); break;
      case 'drop':
        put('rSh', vec(mix(-0.8, -0.35, p))); put('rEl', vec(0, 0, mix(-0.5, -0.1, p))); break;
      case 'throw':
        put('rSh', vec(-1.7 + p * 1.5, 0, -0.5)); put('rEl', vec(-0.5 + p)); if (heading !== null) rotationY = mix(currentFacing(own, action.start), heading, smooth(p)); else rotationY = -0.2 + p * 0.4; break;
      case 'catch': {
        const caught = p > 0.55 ? 1 : 0;
        put('lSh', vec(-1.3, 0, mix(0.45, 0.2, caught))); put('rSh', vec(-1.3, 0, mix(-0.45, -0.2, caught)));
        put('lEl', vec(0, 0, mix(-0.2, -0.55, caught))); put('rEl', vec(0, 0, mix(-0.2, -0.55, caught)));
        put('spine', vec(caught ? 0.1 : -0.05));
        expression = caught ? 'happy' : 'surprised';
        break;
      }
      case 'push':
        put('lSh', vec(-1.1, 0, 0.2)); put('rSh', vec(-1.1, 0, -0.2)); put('lEl', vec(-0.5)); put('rEl', vec(-0.5)); position[0] += p * 0.35; break;
      case 'pull':
        put('lSh', vec(-0.6, 0, 0.5)); put('rSh', vec(-0.6, 0, -0.5)); put('lEl', vec(-1)); put('rEl', vec(-1)); position[0] -= p * 0.25; break;
      case 'defend':
      case 'block':
        put('lSh', vec(-1.4, 0, 0.6)); put('rSh', vec(-1.4, 0, -0.6)); expression = 'afraid'; break;
      case 'dodge': {
        const side = Math.sin(p * Math.PI);
        position[0] += side * 0.45;
        put('spine', vec(0, 0, -side * 0.22)); put('head', vec(0, 0, -side * 0.12));
        expression = 'afraid';
        break;
      }
      case 'punch':
        put('rSh', vec(-1.65, 0, -0.12)); put('rEl', vec(-0.1)); put('spine', vec(0, -0.12, 0)); position[0] += p * 0.12; expression = 'strained'; break;
      case 'kick':
        put('rHip', vec(-0.9, 0, -0.18)); put('rKn', vec(0.25)); put('lSh', vec(-0.8, 0, 0.3)); put('rSh', vec(-0.8, 0, -0.3)); expression = 'strained'; break;
      case 'fight': {
        const swing = Math.sin((timestamp - action.start) * 9);
        put('rSh', vec(-1.2 - Math.max(0, swing) * 0.5, 0, -0.3)); put('lSh', vec(-1.2 - Math.max(0, -swing) * 0.5, 0, 0.3));
        put('rEl', vec(-0.35)); put('lEl', vec(-0.35)); put('spine', vec(0, Math.sin((timestamp - action.start) * 9) * 0.12, 0)); expression = 'strained';
        break;
      }
      case 'talk':
        mouth = Math.max(mouth, 0.15 + Math.abs(Math.sin((timestamp - action.start) * 11)) * 0.65);
        put('rSh', vec(-0.45, 0, -0.18 + Math.sin((timestamp - action.start) * 3.1) * 0.1));
        put('lSh', vec(-0.4, 0, 0.15));
        break;
      case 'listen':
        put('head', vec(-0.08, 0.14, 0)); put('rSh', vec(-0.25, 0, 0.12)); expression = 'curious'; break;
      case 'gesture': {
        const beat = Math.sin((timestamp - action.start) * 4);
        put('rSh', vec(-1.15 + beat * 0.25, 0, -0.4 + beat * 0.2));
        put('lSh', vec(-0.85 - beat * 0.2, 0, 0.35 - beat * 0.12));
        put('rEl', vec(0, 0, -0.35 - beat * 0.15));
        put('head', vec(-0.06, beat * 0.08, 0));
        put('spine', vec(0.03 + beat * 0.02, 0, 0));
        expression = 'confident';
        break;
      }
      case 'lift':
        put('lSh', vec(-1.45, 0, 0.35)); put('rSh', vec(-1.45, 0, -0.35)); put('lEl', vec(-0.2)); put('rEl', vec(-0.2)); expression = 'strained'; break;
      case 'dance': {
        const beat = (timestamp - action.start) * 5.4;
        const sway = Math.sin(beat);
        put('lSh', vec(-1.5 + sway * 0.5, 0, 0.7)); put('rSh', vec(-1.5 - sway * 0.5, 0, -0.7));
        put('lEl', vec(0, 0, -0.5)); put('rEl', vec(0, 0, -0.5));
        put('spine', vec(0, sway * 0.18, 0));
        put('lHip', vec(-0.2 + Math.max(0, -sway) * 0.4)); put('rHip', vec(-0.2 + Math.max(0, sway) * 0.4));
        put('lKn', vec(0.2 + Math.max(0, sway) * 0.3)); put('rKn', vec(0.2 + Math.max(0, -sway) * 0.3));
        put('head', vec(0, sway * 0.15, 0));
        pose.drop = -0.03 + Math.abs(Math.sin(beat)) * 0.05;
        expression = 'happy'; mouth = Math.max(mouth, 0.12);
        break;
      }
      case 'climb': {
        const reach = Math.sin((timestamp - action.start) * 3.4);
        put('lSh', vec(-2.4 + reach * 0.25, 0, 0.35)); put('rSh', vec(-2.4 - reach * 0.25, 0, -0.35));
        put('lEl', vec(-0.3)); put('rEl', vec(-0.3));
        put('lHip', vec(-0.55 + Math.max(0, reach) * 0.3)); put('rHip', vec(-0.55 + Math.max(0, -reach) * 0.3));
        put('lKn', vec(0.7)); put('rKn', vec(0.7));
        pose.drop = Math.sin(p * Math.PI) * 0.35;
        expression = 'strained';
        break;
      }
      case 'crawl':
        pose.drop = -0.52;
        put('lHip', vec(-1.2)); put('rHip', vec(-1.2)); put('lKn', vec(1.5)); put('rKn', vec(1.5));
        put('lSh', vec(-1.5, 0, 0.5)); put('rSh', vec(-1.5, 0, -0.5));
        put('head', vec(-0.3));
        addDisplacement(position, heading ?? LEGACY_WALK_HEADING, p * 0.4);
        break;
      case 'open': case 'close': {
        const swing = action.type === 'open' ? p : 1 - p;
        put('rSh', vec(-1.35, 0, -0.25)); put('rEl', vec(0, 0, -0.3 - swing * 0.4));
        put('rWr', vec(0, swing * 0.9, 0));
        expression = 'focused';
        break;
      }
      case 'hug':
        put('lSh', vec(-1.25, 0, 0.45)); put('rSh', vec(-1.25, 0, -0.45));
        put('lEl', vec(0, 0, -0.75)); put('rEl', vec(0, 0, -0.75));
        put('head', vec(-0.12)); expression = 'happy';
        break;
      case 'handshake': {
        const pump = Math.sin(p * Math.PI * 3) * 0.1;
        put('rSh', vec(-1.2, 0, -0.35 + pump)); put('rEl', vec(0, 0, -0.45));
        expression = 'confident';
        break;
      }
      case 'laugh': {
        const bounce = Math.abs(Math.sin((timestamp - action.start) * 9));
        put('head', vec(-0.3)); put('spine', vec(-0.12));
        put('lSh', vec(-0.6, 0, 0.35)); put('rSh', vec(-0.6, 0, -0.35));
        put('lEl', vec(0, 0, -0.4)); put('rEl', vec(0, 0, -0.4));
        pose.drop = -bounce * 0.03;
        mouth = Math.max(mouth, 0.3 + bounce * 0.5); expression = 'happy';
        break;
      }
      case 'cry':
        put('head', vec(0.35)); put('spine', vec(0.18));
        put('lSh', vec(-1.5, 0, 0.55)); put('rSh', vec(-1.5, 0, -0.55));
        put('lEl', vec(0, 0, -0.9)); put('rEl', vec(0, 0, -0.9));
        expression = 'sad'; mouth = Math.max(mouth, 0.2);
        break;
      case 'nod': {
        const bob = Math.sin((timestamp - action.start) * 6.5);
        put('head', vec(-0.18 + bob * 0.16)); expression = 'neutral';
        break;
      }
      case 'shake-head': {
        const wag = Math.sin((timestamp - action.start) * 6.5);
        put('head', vec(0, wag * 0.3, 0)); expression = 'sad';
        break;
      }
      case 'drink':
        put('rSh', vec(-1.5, 0, -0.55)); put('rEl', vec(0, 0, -1.1)); put('head', vec(-0.14));
        expression = 'neutral';
        break;
      case 'read':
        put('lSh', vec(-1.05, 0, 0.25)); put('rSh', vec(-1.05, 0, -0.25));
        put('lEl', vec(0, 0, -0.75)); put('rEl', vec(0, 0, -0.75));
        put('head', vec(0.32)); expression = 'focused';
        break;
      case 'write': {
        const circle = (timestamp - action.start) * 7;
        put('rSh', vec(-1.05, 0, -0.3)); put('rEl', vec(0, 0, -0.8 + Math.sin(circle) * 0.08));
        put('lSh', vec(-0.9, 0, 0.35)); put('lEl', vec(0, 0, -0.7));
        put('head', vec(0.28)); expression = 'focused';
        break;
      }
      case 'type': {
        const tap = Math.sin((timestamp - action.start) * 14);
        put('lSh', vec(-1.0, 0, 0.3)); put('rSh', vec(-1.0, 0, -0.3));
        put('lEl', vec(0, 0, -0.55 + tap * 0.06)); put('rEl', vec(0, 0, -0.55 - tap * 0.06));
        put('head', vec(0.16)); expression = 'focused';
        break;
      }
      case 'phone':
        put('rSh', vec(-1.45, 0, -0.75)); put('rEl', vec(0, 0, -1.35));
        put('head', vec(-0.08, 0.22, 0)); expression = 'curious';
        break;
      case 'think':
        put('rSh', vec(-1.4, 0, -0.55)); put('rEl', vec(0, 0, -1.25));
        put('head', vec(-0.12, -0.18, 0)); expression = 'confused';
        break;
      case 'shrug': {
        const lift = Math.sin(Math.min(1, p * 1.35) * Math.PI) * 0.5 + 0.25;
        put('lSh', vec(-0.9, 0, 0.85 * lift)); put('rSh', vec(-0.9, 0, -0.85 * lift));
        put('lEl', vec(0, 0, -0.3)); put('rEl', vec(0, 0, -0.3));
        put('head', vec(-0.1)); expression = 'confused';
        break;
      }
      case 'cheer': {
        const hop = Math.abs(Math.sin((timestamp - action.start) * 5.5));
        put('lSh', vec(-2.35, 0, 0.5)); put('rSh', vec(-2.35, 0, -0.5));
        put('lEl', vec(0, 0, -0.3)); put('rEl', vec(0, 0, -0.3));
        put('head', vec(-0.22)); pose.drop = hop * 0.14;
        expression = 'happy'; mouth = Math.max(mouth, 0.4);
        break;
      }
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
  return Object.freeze({ position, rotationY: rotationY ?? 0, pose, mouth, expression });
}

function addDisplacement(position, heading, distance) {
  if (!distance) return;
  position[0] += Math.sin(heading) * distance;
  position[2] += Math.cos(heading) * distance;
}

/** Facing used before a given timestamp: the last completed turn/heading, else camera-forward. */
function currentFacing(own, timestamp) {
  let facing = 0;
  for (const action of own) {
    if (action.start >= timestamp) break;
    if (action.type === 'turn') facing = headingRadians(action.heading) ?? Math.PI / 2;
    else if (['walk', 'run', 'sneak'].includes(action.type) && action.heading !== undefined) facing = headingRadians(action.heading);
    else if (['point', 'gesture', 'talk', 'idle'].includes(action.type) && action.heading !== undefined) facing = headingRadians(action.heading);
  }
  return facing;
}

export { SUPPORTED as ZACH_ACTION_TYPES };
