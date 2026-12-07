// lib/character-director/resolve.js
// Scene resolver: project + scene + time -> complete render state.
// This is the single evaluation path shared by the Remotion renderer and the
// browser preview, so what you preview is exactly what renders.

const { solveCamera, project } = require('./camera');
const { evalCharacter, blinkAt } = require('./actions');
const { evalFace } = require('./face');

// Evaluate one scene at local time t (seconds). Returns:
// { camera, cast: [{ charId, character, x, z, facing, pose, face }], overlays, dialogue }
function evaluateScene(project, scene, t) {
  const byChar = {};
  for (const a of scene.actions || []) {
    (byChar[a.charId] = byChar[a.charId] || []).push(a);
  }
  const castState = {};
  const cast = (scene.cast || []).map((member, i) => {
    const character = project.characters.find((c) => c.id === member.charId) || project.characters[0];
    const seed = (project.seed || 7) * 13 + i * 7;
    const st = evalCharacter(member, byChar[member.charId] || [], t, seed);
    castState[member.charId] = st;
    return { charId: member.charId, character, seed, ...st };
  });

  const camera = solveCamera(scene, t, scene.cast || [], castState);

  const castRendered = cast.map((m) => {
    const blink = blinkAt(t, m.seed);
    const expression = m.pose.expression || 'neutral';
    const face = evalFace(t, expression, m.pose.mouthOpen, blink, m.seed);
    return { ...m, face };
  });

  const overlays = (scene.overlays || []).filter((o) => {
    const t0 = o.t0 || 0;
    const t1 = o.t1 !== undefined ? o.t1 : scene.duration;
    return t >= t0 && t <= t1;
  });
  const dialogue = (scene.dialogue || []).filter((d) => {
    const t0 = d.t0 || 0;
    const t1 = d.t1 !== undefined ? d.t1 : t0 + Math.max(2, (d.text || '').length * 0.055);
    return t >= t0 && t <= t1;
  });

  return { camera, cast: castRendered, overlays, dialogue, t };
}

// Project a world point through the current camera for pixel output.
function projectPoint(state, x, y, z, width, height) {
  return project(state, { x, y, z }, width, height);
}

module.exports = { evaluateScene, projectPoint };
