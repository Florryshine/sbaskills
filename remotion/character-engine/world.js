// remotion/character-engine/world.js
// World geometry builders: turn an environment description and a character's
// evaluated pose state into lists of world-space primitives. The composition
// projects these through the camera, so environments and characters share one
// depth-sorted paint pipeline (real parallax, no flat slideshow look).
//
// Primitive types:
//   poly    { pts: [[x,y,z]...], fill, stroke, lw }
//   line    { a: [x,y,z], b: [x,y,z], color, w }
//   sphere  { p: [x,y,z], rx, ry, color, stroke }   (billboard ellipse)
//   label   { p: [x,y,z], text, size, color, weight }

const TAU = Math.PI * 2;

// Deterministic noise for environment variation.
function n(seed) {
  const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

const ENV_THEMES = {
  classroom: { wall: '#e8edf2', wall2: '#f7f8fa', floor: '#b9a58c', floorLine: 'rgba(70,80,90,.16)', board: '#174b45', accent: '#f3c84b', wood: '#9a6845', woodDark: '#64452f' },
  laboratory: { wall: '#dcecf1', wall2: '#f2f8fa', floor: '#aebfc5', floorLine: 'rgba(50,70,80,.16)', board: '#24516a', accent: '#42a5a5', wood: '#8f9aa3', woodDark: '#5d6870' },
  studio: { wall: '#eee8df', wall2: '#faf6ef', floor: '#b9a58c', floorLine: 'rgba(80,70,60,.16)', board: '#31436b', accent: '#e99b54', wood: '#9a6845', woodDark: '#64452f' },
  street: { wall: '#cfd8de', wall2: '#e8edf0', floor: '#8f969c', floorLine: 'rgba(40,50,60,.18)', board: '#3c4650', accent: '#e2725b', wood: '#7c8891', woodDark: '#525c64' },
  abstract: { wall: '#101828', wall2: '#16213a', floor: '#0d1420', floorLine: 'rgba(255,255,255,.06)', board: '#1c2c4a', accent: '#6366f1', wood: '#22304e', woodDark: '#182338' },
};

function deskPrimitives(x, z, theme, seed) {
  const w = 1.5 + n(seed) * 0.2;
  const y = 0.78;
  const out = [];
  out.push({ type: 'poly', pts: [[x - w, y, z], [x + w, y, z], [x + w, y, z + 0.8], [x - w, y, z + 0.8]], fill: theme.wood, stroke: theme.woodDark, lw: 2 });
  for (const dx of [-w + 0.15, w - 0.15]) {
    for (const dz of [0.12, 0.68]) {
      out.push({ type: 'line', a: [x + dx, 0, z + dz], b: [x + dx, y, z + dz], color: theme.woodDark, w: 5 });
    }
  }
  return out;
}

// Environment geometry. Ground plane is y=0; back wall around z=-5.
function buildEnvironment(env, seed) {
  const type = (env && env.type) || 'classroom';
  const s = seed + (env && env.seed ? env.seed * 17 : 0);
  const theme = ENV_THEMES[type] || ENV_THEMES.classroom;
  const out = [];

  if (type === 'abstract') {
    // Abstract stage: gradient backdrop handled by the composition; add rings.
    for (let i = 0; i < 5; i += 1) {
      const r = 2 + i * 1.4;
      out.push({ type: 'sphere', p: [0, 1.6, -6], rx: r, ry: r * 0.62, color: 'none', stroke: theme.accent, lw: 2 + i });
    }
    out.push({ type: 'sphere', p: [0, 0.02, 0], rx: 7, ry: 2.2, color: 'rgba(99,102,241,.12)' });
    return { theme, primitives: out, sky: [theme.wall, theme.wall2] };
  }

  // Shared room shell.
  out.push({ type: 'poly', pts: [[-8, 0, -5.5], [8, 0, -5.5], [8, 0, 6], [-8, 0, 6]], fill: theme.floor });
  out.push({ type: 'poly', pts: [[-8, 0, -5.5], [8, 0, -5.5], [8, 5.2, -5.5], [-8, 5.2, -5.5]], fill: theme.wall });
  for (let x = -7; x <= 7; x += 1) out.push({ type: 'line', a: [x, 0, -5.4], b: [x, 0, 5.6], color: theme.floorLine, w: 1 });
  for (let z = -5; z <= 5; z += 1) out.push({ type: 'line', a: [-8, 0, z], b: [8, 0, z], color: theme.floorLine, w: 1 });
  // Skirting board.
  out.push({ type: 'poly', pts: [[-8, 0, -5.45], [8, 0, -5.45], [8, 0.18, -5.45], [-8, 0.18, -5.45]], fill: theme.wall2, stroke: theme.floorLine, lw: 1 });

  if (type === 'street') {
    // Road, lampposts, bench, planters.
    out.push({ type: 'poly', pts: [[-8, 0.005, 0.4], [8, 0.005, 0.4], [8, 0.005, 2.2], [-8, 0.005, 2.2]], fill: '#5b636b' });
    for (const lx of [-4.5, 1.5, 5.5]) {
      out.push({ type: 'line', a: [lx, 0, -3.4], b: [lx, 4.2, -3.4], color: '#3c4650', w: 7 });
      out.push({ type: 'sphere', p: [lx, 4.3, -3.4], rx: 0.16, ry: 0.16, color: theme.accent });
    }
    out.push({ type: 'poly', pts: [[-2.6, 0.55, 3.0], [0.6, 0.55, 3.0], [0.6, 0.75, 3.4], [-2.6, 0.75, 3.4]], fill: theme.wood, stroke: theme.woodDark, lw: 2 });
    for (const px of [-5.8, 3.4]) {
      out.push({ type: 'poly', pts: [[px - 0.35, 0, 2.2], [px + 0.35, 0, 2.2], [px + 0.35, 0.4, 2.2], [px - 0.35, 0.4, 2.2]], fill: theme.woodDark });
      out.push({ type: 'sphere', p: [px, 0.7, 2.2], rx: 0.42, ry: 0.34, color: '#5c9561' });
    }
    return { theme, primitives: out, sky: [theme.wall, theme.wall2] };
  }

  // Chalkboard / whiteboard on the back wall.
  const boardY = 1.45, boardTop = 3.45;
  out.push({ type: 'poly', pts: [[-3.6, boardY, -5.4], [3.6, boardY, -5.4], [3.6, boardTop, -5.4], [-3.6, boardTop, -5.4]], fill: '#34434c' });
  out.push({ type: 'poly', pts: [[-3.35, boardY + 0.2, -5.36], [3.35, boardY + 0.2, -5.36], [3.35, boardTop - 0.2, -5.36], [-3.35, boardTop - 0.2, -5.36]], fill: theme.board });
  // Chalk-style lesson marks.
  out.push({ type: 'line', a: [-2.7, 2.75, -5.32], b: [-0.8, 2.75, -5.32], color: '#f5f3e8', w: 3 });
  out.push({ type: 'line', a: [-2.7, 2.35, -5.32], b: [1.7, 2.35, -5.32], color: '#dce9e4', w: 2 });
  out.push({ type: 'line', a: [1.25, 2.8, -5.32], b: [2.55, 2.2, -5.32], color: theme.accent, w: 3 });
  out.push({ type: 'line', a: [2.55, 2.2, -5.32], b: [2.55, 2.8, -5.32], color: theme.accent, w: 3 });

  if (type === 'classroom') {
    // Windows on the right wall area of the back wall.
    out.push({ type: 'poly', pts: [[4.2, 1.5, -5.38], [6.2, 1.5, -5.38], [6.2, 3.7, -5.38], [4.2, 3.7, -5.38]], fill: '#c8e3ed', stroke: '#ffffff', lw: 5 });
    out.push({ type: 'line', a: [5.2, 1.5, -5.36], b: [5.2, 3.7, -5.36], color: '#ffffff', w: 3 });
    out.push({ type: 'line', a: [4.2, 2.6, -5.36], b: [6.2, 2.6, -5.36], color: '#ffffff', w: 3 });
    // Door on the left.
    out.push({ type: 'poly', pts: [[-6.3, 0, -5.38], [-4.7, 0, -5.38], [-4.7, 3.0, -5.38], [-6.3, 3.0, -5.38]], fill: '#7c5a3c', stroke: '#5d422b', lw: 3 });
    out.push({ type: 'sphere', p: [-4.85, 1.5, -5.34], rx: 0.05, ry: 0.05, color: theme.accent });
    // Teacher's desk + student desks.
    out.push(...deskPrimitives(0, 1.6, theme, s));
    out.push(...deskPrimitives(-3.2, 3.4, theme, s + 3));
    out.push(...deskPrimitives(3.2, 3.4, theme, s + 5));
    // Plant.
    out.push({ type: 'line', a: [-6.9, 0.15, 2.4], b: [-6.9, 1.35, 2.4], color: '#547b4b', w: 7 });
    out.push({ type: 'sphere', p: [-6.9, 1.45, 2.4], rx: 0.46, ry: 0.36, color: '#5c9561' });
  }

  if (type === 'laboratory') {
    // Lab bench with equipment.
    out.push({ type: 'poly', pts: [[-1.2, 0.95, -2.2], [3.4, 0.95, -2.2], [3.4, 0.95, -1.3], [-1.2, 0.95, -1.3]], fill: '#c9d4d9', stroke: '#8f9aa3', lw: 2 });
    out.push({ type: 'sphere', p: [1.8, 1.25, -2.0], rx: 0.22, ry: 0.28, color: '#7fd3c7', stroke: '#42a5a5', lw: 2 });
    out.push({ type: 'sphere', p: [0.6, 1.2, -1.9], rx: 0.14, ry: 0.2, color: '#f3c84b' });
    out.push({ type: 'sphere', p: [2.9, 1.18, -1.9], rx: 0.16, ry: 0.22, color: '#e2725b' });
    // Fume hood outline + shelves.
    out.push({ type: 'poly', pts: [[-4.8, 1.2, -5.36], [-3.0, 1.2, -5.36], [-3.0, 3.6, -5.36], [-4.8, 3.6, -5.36]], fill: '#d7e4ea', stroke: '#8f9aa3', lw: 3 });
    for (let i = 0; i < 3; i += 1) {
      out.push({ type: 'sphere', p: [-4.3 + i * 0.5, 1.7, -5.3], rx: 0.1, ry: 0.14, color: i === 1 ? '#42a5a5' : '#9fc7d4' });
    }
  }

  if (type === 'studio') {
    // Softbox lights and a ring light.
    out.push({ type: 'poly', pts: [[-5.2, 3.0, 1.0], [-4.2, 3.0, 1.0], [-4.2, 4.2, 1.0], [-5.2, 4.2, 1.0]], fill: '#fdfdf6', stroke: '#31436b', lw: 3 });
    out.push({ type: 'line', a: [-4.7, 4.2, 1.0], b: [-4.7, 5.0, 1.0], color: '#31436b', w: 4 });
    out.push({ type: 'sphere', p: [4.6, 2.6, 0.4], rx: 0.7, ry: 0.7, color: 'none', stroke: theme.accent, lw: 6 });
    out.push({ type: 'line', a: [4.6, 1.9, 0.4], b: [4.6, 0, 0.4], color: '#31436b', w: 4 });
  }

  return { theme, primitives: out, sky: [theme.wall, theme.wall2] };
}

// Character rig: build world-space primitives from an evaluated pose state.
// state: { x, z, facing, pose, character, seed }
function buildCharacter(state, t) {
  const c = state.character || {};
  const p = state.pose || {};
  const skin = c.skin || '#8c563d';
  const hair = c.hair || '#171c24';
  const shirt = c.shirt || '#f4f6f8';
  const trousers = c.trousers || '#263a57';
  const pr = (c.proportions || {});
  const legH = pr.legH || 1.0;
  const torsoH = pr.torsoH || 1.1;
  const headR = pr.headR || 0.34;
  const armL = pr.armL || 0.85;

  const f = state.facing || 1;
  const x = state.x;
  const z = state.z || 0;
  const out = [];
  const sitting = !!p.sitting;
  const bounce = p.bounce || 0;
  const breathe = p.breathe || 0;
  const walk = p.walkPhase !== undefined && p.walkPhase >= 0 ? p.walkPhase : -1;
  const hipY = sitting ? 0.52 : legH * 0.98 + bounce;
  const shoulderY = sitting ? hipY + torsoH * 0.82 : hipY + torsoH + breathe;

  // Ground shadow.
  out.push({ type: 'sphere', p: [x, 0.015, z], rx: 0.42, ry: 0.12, color: 'rgba(0,0,0,.18)' });

  // Legs (simple two-segment with walk swing).
  const swing = walk >= 0 ? Math.sin(walk) * 0.28 : 0;
  const lift = walk >= 0 ? Math.abs(Math.cos(walk)) * 0.08 : 0;
  for (const side of [-1, 1]) {
    const sw = side * swing;
    const hipX = x + side * 0.17;
    const footX = hipX + sw * f;
    const kneeY = sitting ? 0.32 : hipY * 0.55;
    const footY = sitting ? 0.08 : Math.max(0.02, lift * (side === 1 ? 1 : 0.4));
    out.push({ type: 'line', a: [hipX, hipY, z], b: [hipX + sw * f * 0.5, kneeY, z], color: trousers, w: 13 });
    out.push({ type: 'line', a: [hipX + sw * f * 0.5, kneeY, z], b: [footX, footY, z + (sitting ? 0.25 : 0.04)], color: trousers, w: 12 });
    out.push({ type: 'sphere', p: [footX, footY + 0.05, z + (sitting ? 0.3 : 0.1)], rx: 0.16, ry: 0.08, color: '#272c35' });
  }

  // Torso (billboard capsule) + neck.
  out.push({ type: 'sphere', p: [x, hipY + (shoulderY - hipY) * 0.5, z], rx: 0.34, ry: (shoulderY - hipY) * 0.62, color: shirt, stroke: 'rgba(0,0,0,.08)', lw: 1.5 });
  out.push({ type: 'line', a: [x, shoulderY, z], b: [x, shoulderY + 0.12, z], color: skin, w: 10 });

  // Arms: shoulder -> elbow -> hand. armR lifts/extends (wave, point, present...).
  const armPose = (side, liftAmt, extendAmt) => {
    const sx = x + side * 0.3;
    const sy = shoulderY - 0.04;
    const dir = side * f;
    const elbowX = sx + dir * (0.18 + extendAmt * 0.16);
    const elbowY = sy - armL * 0.45 + liftAmt * 0.25;
    const handX = sx + dir * (0.24 + extendAmt * 0.5);
    const handY = sy - armL * 0.85 + liftAmt * 1.05;
    out.push({ type: 'line', a: [sx, sy, z], b: [elbowX, elbowY, z], color: shirt, w: 14 });
    out.push({ type: 'line', a: [elbowX, elbowY, z], b: [handX, handY, z], color: skin, w: 10 });
    out.push({ type: 'sphere', p: [handX, handY, z], rx: 0.085, ry: 0.085, color: skin });
  };
  armPose(-1, p.armLLift || 0, p.armL || 0);
  armPose(1, p.armRLift || 0, p.armR || 0);

  // Head + face anchor. Face features are painted in screen space by the
  // composition using this anchor (billboarding keeps them readable at any
  // camera angle).
  const nod = p.headNod || 0;
  const tilt = p.headTilt || 0;
  const headY = shoulderY + 0.12 + headR + nod * 0.3;
  out.push({ type: 'sphere', p: [x, headY, z], rx: headR, ry: headR * 1.22, color: skin });
  out.push({ type: 'sphere', p: [x, headY + headR * 0.55, z], rx: headR * 1.02, ry: headR * 0.62, color: hair });

  return {
    primitives: out,
    face: {
      anchor: [x, headY + headR * 0.05, z],
      headR, skin, hair, facing: f, tilt, nod,
      face: state.face || {},
      expressionMouth: state.face ? state.face.mouth : 'neutral',
    },
  };
}

module.exports = { ENV_THEMES, buildEnvironment, buildCharacter, deskPrimitives };
