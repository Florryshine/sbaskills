// lib/character-engine/camera.js
// Camera-directing system: shot presets, keyframed tracks, easing and a
// 2.5D pinhole projector. World units: metres. +z is away from the default
// camera, +y is up, +x is screen-right at angle 0.

const clamp = (n, a, b) => Math.max(a, Math.min(b, n));

// --- easing -------------------------------------------------------------
const EASE = {
  linear: (t) => t,
  easeIn: (t) => t * t,
  easeOut: (t) => 1 - (1 - t) * (1 - t),
  easeInOut: (t) => t * t * (3 - 2 * t),
  expoOut: (t) => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * t)),
};

function ease(name, t) {
  return (EASE[name] || EASE.easeInOut)(clamp(t, 0, 1));
}

// --- shot presets ---------------------------------------------------------
// Each preset positions the camera relative to the shot target.
//   r: distance, h: camera height, f: focal multiplier, a: azimuth offset,
//   side: lateral offset fraction of r (over-the-shoulder style framing).
const SHOT_PRESETS = {
  wide: { r: 8.0, h: 3.0, f: 1.0, a: 0, side: 0 },
  medium: { r: 5.0, h: 2.4, f: 1.25, a: 0.18, side: 0 },
  closeUp: { r: 2.6, h: 2.25, f: 1.7, a: 0.12, side: 0.12 },
  extremeCloseUp: { r: 1.5, h: 2.3, f: 2.4, a: 0.08, side: 0.1 },
  overShoulder: { r: 3.1, h: 2.3, f: 1.55, a: 0.4, side: 0.45 },
  highAngle: { r: 6.5, h: 5.6, f: 1.05, a: 0, side: 0, tilt: 0.35 },
  lowAngle: { r: 5.5, h: 0.55, f: 1.15, a: 0, side: 0, tilt: -0.3 },
  twoShot: { r: 6.6, h: 2.5, f: 1.1, a: 0.1, side: 0 },
  custom: { r: 6.0, h: 2.5, f: 1.2, a: 0, side: 0 },
};

const vec = (x, y, z) => ({ x, y, z });
const mixV = (a, b, t) => vec(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, a.z + (b.z - a.z) * t);
const mixN = (a, b, t) => a + (b - a) * t;
const sub = (a, b) => vec(a.x - b.x, a.y - b.y, a.z - b.z);
const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
const cross = (a, b) => vec(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);
const norm = (a) => { const m = Math.hypot(a.x, a.y, a.z) || 1; return vec(a.x / m, a.y / m, a.z / m); };

// Default interest point for named scene targets (world coords).
const NAMED_TARGETS = {
  board: vec(0, 2.2, -4.7),
  desk: vec(0, 1.1, 1.4),
  door: vec(-5.5, 1.4, -4.6),
  window: vec(5.2, 2.4, -4.8),
  experiment: vec(1.8, 1.2, -2.2),
  centre: vec(0, 1.4, 0),
};

function targetPoint(entry, cast, t, charState) {
  if (entry.point) return vec(entry.point[0], entry.point[1], entry.point[2] ?? 0);
  if (entry.target && NAMED_TARGETS[entry.target]) return NAMED_TARGETS[entry.target];
  const member = cast.find((c) => c.charId === entry.target);
  if (member) {
    const st = (charState && charState[member.charId]) || {};
    const x = st.x !== undefined ? st.x : member.x;
    const faceDir = st.facing !== undefined ? st.facing : member.facing;
    return vec(x - faceDir * 0.15, 2.1, member.z ?? 0); // roughly head height
  }
  return NAMED_TARGETS.centre;
}

// Build one camera entry's parameters at its local time (0..1 within entry).
function entryCamera(entry, base) {
  const preset = SHOT_PRESETS[entry.shot] || SHOT_PRESETS.custom;
  const zoom = clamp(Number(entry.zoom) || 1, 0.4, 4);
  const pan = Number(entry.pan) || 0; // radians around target
  const tilt = (Number(entry.tilt) || 0) + (preset.tilt || 0);
  const azimuth = (Number(entry.angle) || 0) + preset.a + pan;
  const r = clamp((Number(entry.radius) || preset.r) / zoom, 0.8, 30);
  const h = (Number(entry.height) || preset.h) + tilt * 2.2;
  const side = preset.side * r;
  return { r, h, f: preset.f * zoom, azimuth, side };
}

function cameraAt(entry, tgt, k) {
  const from = entryCamera(entry, null);
  const local = ease(entry.ease, k);
  // Optional in-shot motion: zoomTo / panTo drift across the entry duration.
  const zoomFrom = from.r, panFrom = from.azimuth;
  let r = zoomFrom;
  let azimuth = panFrom;
  if (entry.zoomTo) r = mixN(zoomFrom, clamp(zoomFrom / clamp(Number(entry.zoomTo) || 1, 0.4, 4), 0.8, 30), local);
  if (entry.panTo) azimuth = mixN(panFrom, panFrom + (Number(entry.panTo) || 0), local);
  return {
    pos: vec(
      tgt.x + Math.sin(azimuth) * r + Math.cos(azimuth + Math.PI / 2) * entry_side(entry),
      entry.h !== undefined ? entry.h : 2.5,
      tgt.z + Math.cos(azimuth) * r
    ),
    focal: from.f,
    r,
  };
}
const entry_side = () => 0; // side offset handled via azimuth presets for now

// Solve the full camera state for a scene at time t (seconds).
// Returns { pos, target, focal, right, up, forward, shotIndex }.
function solveCamera(scene, t, cast, charState) {
  const track = (scene.camera || []).slice().sort((a, b) => (a.at || 0) - (b.at || 0));
  const dur = scene.duration;
  if (!track.length) {
    const tgt = NAMED_TARGETS.centre;
    return finalize(vec(0, 2.6, 8), tgt, 1.1);
  }
  // find active entry (last entry whose at <= t); k = progress inside it
  let idx = 0;
  for (let i = 0; i < track.length; i += 1) if (t >= (track[i].at || 0)) idx = i;
  const entry = track[idx];
  const t0 = entry.at || 0;
  const d = Math.max(0.001, Number(entry.dur) || Math.max(0.001, dur - t0));
  const k = clamp((t - t0) / d, 0, 1);

  // Targets move (characters walk), so evaluate continuously.
  const tgt = targetPoint(entry, cast, t, charState);
  const cur = cameraAt(entry, tgt, k);

  // Blend from the previous entry near its end for smooth transitions.
  let pos = cur.pos;
  let focal = cur.focal;
  if (idx > 0) {
    const prev = track[idx - 1];
    const pt0 = prev.at || 0;
    const pd = Math.max(0.001, Number(prev.dur) || Math.max(0.001, t0 - pt0));
    const pk = clamp((t - pt0) / pd, 0, 1);
    if (pk >= 1) {
      // Between prev end and cur start: blend over BLEND seconds.
      const BLEND = 0.8;
      const ptgt = targetPoint(prev, cast, t, charState);
      const pcam = cameraAt(prev, ptgt, 1);
      const overlap = clamp((t - Math.max(t0, pt0 + pd)) / BLEND, 0, 1);
      const b = ease('easeInOut', overlap);
      pos = mixV(pcam.pos, cur.pos, b);
      focal = mixN(pcam.focal, cur.focal, b);
    }
  }
  return finalize(pos, tgt, focal);
}

function finalize(pos, target, focal) {
  const forward = norm(sub(target, pos));
  const right = norm(cross(forward, vec(0, 1, 0)));
  const up = norm(cross(right, forward));
  return { pos, target, focal, right, up, forward };
}

// Pinhole projection. Returns null when the point is behind the camera.
function project(state, p, width, height) {
  const rel = sub(p, state.pos);
  const depth = dot(rel, state.forward);
  if (depth <= 0.15) return null;
  const f = state.focal * Math.min(width, height) * 0.62;
  return {
    x: width / 2 + (dot(rel, state.right) * f) / depth,
    y: height * 0.55 - (dot(rel, state.up) * f) / depth,
    scale: f / depth,
    depth,
  };
}

module.exports = { SHOT_PRESETS, NAMED_TARGETS, ease, EASE, solveCamera, project, vec };
