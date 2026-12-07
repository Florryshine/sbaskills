// lib/character-director/camera.js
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
  return (EASE[name] || EASE.easeInOut)(clamp(Number(t) || 0, 0, 1));
}

// --- shot presets ---------------------------------------------------------
// Each preset positions the camera relative to the shot target.
//   r: distance, h: camera height, f: focal multiplier, a: azimuth offset,
//   tilt: extra vertical angle (high/low angle looks).
const SHOT_PRESETS = {
  wide: { r: 8.0, h: 3.0, f: 1.0, a: 0, tilt: 0 },
  medium: { r: 5.0, h: 2.4, f: 1.25, a: 0.18, tilt: 0 },
  closeUp: { r: 2.6, h: 2.25, f: 1.7, a: 0.12, tilt: 0 },
  extremeCloseUp: { r: 1.5, h: 2.3, f: 2.4, a: 0.08, tilt: 0 },
  overShoulder: { r: 3.1, h: 2.3, f: 1.55, a: 0.42, tilt: 0 },
  highAngle: { r: 6.5, h: 5.6, f: 1.05, a: 0, tilt: 0.32 },
  lowAngle: { r: 5.5, h: 0.55, f: 1.15, a: 0, tilt: -0.28 },
  twoShot: { r: 6.6, h: 2.5, f: 1.1, a: 0.1, tilt: 0 },
  custom: { r: 6.0, h: 2.5, f: 1.2, a: 0, tilt: 0 },
};

const vec = (x, y, z) => ({ x, y, z });
const mixV = (a, b, t) => vec(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, a.z + (b.z - a.z) * t);
const mixN = (a, b, t) => a + (b - a) * t;
const sub = (a, b) => vec(a.x - b.x, a.y - b.y, a.z - b.z);
const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
const cross = (a, b) => vec(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);
const norm = (a) => { const m = Math.hypot(a.x, a.y, a.z) || 1; return vec(a.x / m, a.y / m, a.z / m); };

// Default interest points for named scene targets (world coords).
const NAMED_TARGETS = {
  board: vec(0, 2.2, -4.7),
  desk: vec(0, 1.1, 1.4),
  door: vec(-5.5, 1.4, -4.6),
  window: vec(5.2, 2.4, -4.8),
  experiment: vec(1.8, 1.2, -2.2),
  centre: vec(0, 1.4, 0),
};

// Resolve the world point a camera entry aims at. Character targets are
// evaluated continuously so the camera tracks walking characters.
function targetPoint(entry, cast, charState) {
  if (entry.point) return vec(Number(entry.point[0]) || 0, Number(entry.point[1]) || 0, Number(entry.point[2]) || 0);
  if (entry.target && NAMED_TARGETS[entry.target]) return NAMED_TARGETS[entry.target];
  const member = cast.find((c) => c.charId === entry.target);
  if (member) {
    const st = (charState && charState[member.charId]) || {};
    const x = st.x !== undefined ? st.x : member.x;
    const faceDir = st.facing !== undefined ? st.facing : (member.facing || 1);
    const z = member.z || 0;
    return vec(x - faceDir * 0.12, 2.05, z);
  }
  return NAMED_TARGETS.centre;
}

// Camera parameters for one entry at local progress k in [0,1].
function entryCamera(entry, k) {
  const preset = SHOT_PRESETS[entry.shot] || SHOT_PRESETS.custom;
  const zoom = clamp(Number(entry.zoom) || 1, 0.4, 4);
  const local = ease(entry.ease || 'easeInOut', k);
  let r = clamp((Number(entry.radius) || preset.r) / zoom, 0.8, 30);
  if (entry.zoomTo) r = mixN(r, clamp(r / clamp(Number(entry.zoomTo) || 1, 0.4, 4), 0.8, 30), local);
  const h = (Number(entry.height) || preset.h) + ((Number(entry.tilt) || 0) + preset.tilt) * 2.2;
  let azimuth = (Number(entry.angle) || 0) + preset.a + (Number(entry.pan) || 0);
  if (entry.panTo) azimuth = mixN(azimuth, azimuth + (Number(entry.panTo) || 0), local);
  const f = preset.f * zoom;
  return { pos: vec(
    entry.target ? 0 : 0, 0, 0 // placeholder, computed below with the target
  ), r, h, azimuth, f };
}

function positionFor(tgt, cam) {
  return vec(
    tgt.x + Math.sin(cam.azimuth) * cam.r,
    cam.h,
    tgt.z + Math.cos(cam.azimuth) * cam.r
  );
}

// Solve the full camera state for a scene at time t (seconds).
// Returns { pos, target, focal, right, up, forward }.
function solveCamera(scene, t, cast, charState) {
  const track = (scene.camera || []).slice().sort((a, b) => (a.at || 0) - (b.at || 0));
  const dur = scene.duration;
  const fallback = () => finalize(positionFor(NAMED_TARGETS.centre, entryCamera({ shot: 'wide' }, 0)), NAMED_TARGETS.centre, 1.0);
  if (!track.length) return fallback();

  let idx = 0;
  for (let i = 0; i < track.length; i += 1) if (t >= (track[i].at || 0)) idx = i;
  const entry = track[idx];
  const t0 = entry.at || 0;
  const d = Math.max(0.001, Number(entry.dur) || Math.max(0.001, dur - t0));
  const k = clamp((t - t0) / d, 0, 1);

  const tgt = targetPoint(entry, cast, charState);
  const cur = entryCamera(entry, k);
  let pos = positionFor(tgt, cur);
  let focal = cur.f;

  // Blend from the previous entry over BLEND seconds after it ends, so cuts
  // between shots feel like a camera operator repositioning, not a slideshow.
  if (idx > 0) {
    const prev = track[idx - 1];
    const pt0 = prev.at || 0;
    const pd = Math.max(0.001, Number(prev.dur) || Math.max(0.001, t0 - pt0));
    const prevEnd = pt0 + pd;
    if (t > prevEnd) {
      const BLEND = Math.min(0.9, (t0 + d) - prevEnd > 0 ? 0.9 : 0.9);
      const b = ease('easeInOut', clamp((t - prevEnd) / BLEND, 0, 1));
      if (b > 0) {
        const ptgt = targetPoint(prev, cast, charState);
        const pcam = entryCamera(prev, 1);
        pos = mixV(positionFor(ptgt, pcam), pos, b);
        focal = mixN(pcam.f, focal, b);
      }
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
  const f = (Number(state.focal) || 1) * Math.min(width, height) * 0.62;
  return {
    x: width / 2 + (dot(rel, state.right) * f) / depth,
    y: height * 0.55 - (dot(rel, state.up) * f) / depth,
    scale: f / depth,
    depth,
  };
}

module.exports = { SHOT_PRESETS, NAMED_TARGETS, EASE, ease, solveCamera, project, vec };
