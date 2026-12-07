// lib/character-engine/actions.js
// Action library: timeline actions -> per-character continuous pose state.
// Pose values are blended so several actions can run at once (talk + blink +
// gesture + walk). All envelopes are deterministic (no Math.random).

const ACTIONS = ['idle','walk','run','wave','point','present','nod','shake','talk',
  'reactSurprise','reactConfused','cheer','laugh','sit','stand','turn','lookAt','expression'];

const DEFAULT_DUR = { wave: 1.4, point: 1.6, present: 2.5, nod: 0.9, shake: 1.2,
  reactSurprise: 1.2, reactConfused: 1.8, cheer: 1.6, laugh: 1.6, turn: 0.6, lookAt: 1.5, talk: 2 };

function envelope(t, t0, dur, attack = 0.25, release = 0.3) {
  if (t < t0 || t > t0 + dur) return 0;
  const a = clamp((t - t0) / Math.max(0.05, dur * attack), 0, 1);
  const r = clamp((t0 + dur - t) / Math.max(0.05, dur * release), 0, 1);
  return Math.min(a, r);
}
const clamp = (n, a, b) => Math.max(a, Math.min(b, n));

// Deterministic pseudo-random in [0,1) from an integer seed.
function rand(seed) {
  const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

// Evaluate a character's continuous state at scene time t.
// cast: scene.cast entry; actions: this character's actions in the scene.
function evalCharacter(castMember, actions, t, seed) {
  const base = { x: castMember.x, z: castMember.z ?? 0, facing: castMember.facing ?? 1 };
  const pose = {
    lean: 0, headNod: 0, headTilt: 0, armR: 0, armRLift: 0, armL: 0, armLLift: 0,
    elbowR: 0.25, elbowL: 0.25, pointTarget: null, sitting: false, walkPhase: -1,
    crouch: 0, bounce: 0, mouthOpen: 0, lookDir: 0, expression: 'neutral',
  };
  let facing = base.facing;

  for (const a of actions) {
    const at = a.at || 0;
    const dur = Math.max(0.2, Number(a.dur) || DEFAULT_DUR[a.do] || 1.5);
    const e = envelope(t, at, dur);
    switch (a.do) {
      case 'walk':
      case 'run': {
        const speed = Math.max(20, Number(a.speed) || (a.do === 'run' ? 320 : 120));
        const from = a.from !== undefined ? a.from : base.x;
        const to = a.to !== undefined ? a.to : from;
        const wDur = (Math.abs(to - from) / speed) * 100; // world units are ~px/100
        const travelDur = Math.max(0.2, Math.min(dur, wDur || dur));
        const k = clamp((t - at) / travelDur, 0, 1);
        if (t >= at) {
          base.x = from + (to - from) * k;
          if (t <= at + dur) pose.walkPhase = (t - at) * (a.do === 'run' ? 3.4 : 2.2);
        }
        if (to !== from) facing = to > from ? 1 : -1;
        break;
      }
      case 'turn': if (t >= at + dur * 0.4) facing = a.facing !== undefined ? a.facing : -facing; break;
      case 'sit': if (t >= at) pose.sitting = true; break;
      case 'stand': if (t >= at) pose.sitting = false; break;
      case 'wave': pose.armR = Math.max(pose.armR, e); pose.armRLift = Math.max(pose.armRLift, e); break;
      case 'point': case 'present': {
        pose.armR = Math.max(pose.armR, e);
        pose.elbowR = Math.max(pose.elbowR, e * 0.9);
        pose.pointTarget = a.target || null;
        if (a.facing !== undefined) facing = a.facing;
        break;
      }
      case 'nod': pose.headNod = Math.max(pose.headNod, Math.sin(clamp((t - at) / dur, 0, 1) * Math.PI * 2) * 0.14 * e); break;
      case 'shake': pose.headTilt = Math.max(pose.headTilt, Math.sin(clamp((t - at) / dur, 0, 1) * Math.PI * 3) * 0.2 * e); break;
      case 'talk': {
        pose.armL = Math.max(pose.armL, e * (0.5 + 0.5 * Math.sin(t * 6 + seed)));
        pose.armR = Math.max(pose.armR, e * (0.5 + 0.5 * Math.sin(t * 5 + seed + 2)));
        pose.mouthOpen = Math.max(pose.mouthOpen, e * (0.35 + 0.65 * Math.abs(Math.sin(t * 11))));
        break;
      }
      case 'reactSurprise': {
        pose.armRLift = Math.max(pose.armRLift, e * 0.7);
        pose.armLLift = Math.max(pose.armLLift, e * 0.7);
        pose.bounce = Math.max(pose.bounce, Math.sin(clamp((t - at) / dur, 0, 1) * Math.PI) * 0.12);
        break;
      }
      case 'reactConfused': pose.headTilt = Math.max(pose.headTilt, 0.28 * e); pose.armRLift = Math.max(pose.armRLift, 0.4 * e); break;
      case 'cheer': pose.armRLift = Math.max(pose.armRLift, e); pose.armLLift = Math.max(pose.armLLift, e); pose.bounce = Math.max(pose.bounce, Math.abs(Math.sin(t * 9)) * 0.1 * e); break;
      case 'laugh': pose.headNod = Math.max(pose.headNod, Math.sin(t * 14) * 0.06 * e); pose.bounce = Math.max(pose.bounce, Math.abs(Math.sin(t * 12)) * 0.06 * e); pose.mouthOpen = Math.max(pose.mouthOpen, e); break;
      case 'lookAt': if (t >= at) pose.lookDir = a.dir !== undefined ? a.dir : (a.facing !== undefined ? a.facing : 0); break;
      case 'expression': if (t >= at && a.expression) pose.expression = a.expression; break;
      default: break;
    }
  }

  // Idle life: breathing + micro sway, suppressed while walking.
  const idle = pose.walkPhase < 0 ? 1 : 0;
  pose.breathe = idle * Math.sin(t * 2.1 + seed * 3) * 0.02;
  pose.headTilt += idle * Math.sin(t * 0.9 + seed) * 0.02;

  return { x: base.x, z: base.z, facing, pose };
}

// Blink schedule: 2-5 blinks per 10s, deterministic per seed.
function blinkAt(t, seed) {
  const period = 3.2 + rand(seed) * 1.4;
  const phase = (t + rand(seed + 9) * period) % period;
  const blinkDur = 0.14;
  if (phase < blinkDur) return 1 - Math.abs((phase / blinkDur) * 2 - 1);
  return 0;
}

module.exports = { ACTIONS, DEFAULT_DUR, evalCharacter, blinkAt, envelope, rand };
