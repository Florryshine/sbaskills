// remotion/character-engine/CharacterEngineVideo.jsx
// Camera-Directed Character Animation Engine — Remotion composition.
// One composition renders every project: it evaluates the shared engine
// (lib/character-engine) at the current frame, projects the world through the
// directed camera and paints depth-sorted SVG. The browser editor preview and
// the final render run the exact same evaluation path.

import React from 'react';
import {AbsoluteFill, useCurrentFrame, Audio, staticFile} from 'remotion';
import {evaluateScene, projectPoint} from '../../../lib/character-engine/resolve';
import {sceneStart, projectDuration} from '../../../lib/character-engine/schema';
import {buildEnvironment, buildCharacter} from './world';

const lerp = (a, b, t) => a + (b - a) * t;

// Locate which scene is on screen at global time t (seconds).
function sceneAt(project, t) {
  let acc = 0;
  for (const s of project.scenes) {
    const d = Number(s.duration) || 0;
    if (t < acc + d || s === project.scenes[project.scenes.length - 1]) {
      return { scene: s, local: Math.max(0, t - acc) };
    }
    acc += d;
  }
  const last = project.scenes[project.scenes.length - 1];
  return { scene: last, local: last ? (Number(last.duration) || 0) : 0 };
}

// Project a world-space primitive list into screen space and depth-sort.
function paintPrimitives(prims, cam, width, height) {
  const painted = [];
  prims.forEach((pr, idx) => {
    if (pr.type === 'poly') {
      const pts = pr.pts.map((p) => projectPoint(cam, p[0], p[1], p[2], width, height));
      if (pts.some((q) => !q)) return;
      const zs = pr.pts.reduce((s, p) => s + p[2], 0) / pr.pts.length;
      painted.push({ z: zs, el: (
        <polygon
          key={`p${idx}`}
          points={pts.map((q) => `${q.x.toFixed(1)},${q.y.toFixed(1)}`).join(' ')}
          fill={pr.fill}
          stroke={pr.stroke || 'none'}
          strokeWidth={pr.stroke ? ((pr.lw || 2) * (pts[0].scale + pts[1].scale)) / 2 / 90 : 0}
        />
      ) });
    } else if (pr.type === 'line') {
      const a = projectPoint(cam, pr.a[0], pr.a[1], pr.a[2], width, height);
      const b = projectPoint(cam, pr.b[0], pr.b[1], pr.b[2], width, height);
      if (!a || !b) return;
      painted.push({ z: (pr.a[2] + pr.b[2]) / 2, el: (
        <line
          key={`l${idx}`}
          x1={a.x} y1={a.y} x2={b.x} y2={b.y}
          stroke={pr.color}
          strokeWidth={Math.max(1, (pr.w || 3) * ((a.scale + b.scale) / 2) / 90)}
          strokeLinecap="round"
        />
      ) });
    } else if (pr.type === 'sphere') {
      const q = projectPoint(cam, pr.p[0], pr.p[1], pr.p[2], width, height);
      if (!q) return;
      painted.push({ z: pr.p[2], el: (
        <ellipse
          key={`s${idx}`}
          cx={q.x} cy={q.y}
          rx={Math.max(1, pr.rx * q.scale / 90)}
          ry={Math.max(1, pr.ry * q.scale / 90)}
          fill={pr.color === 'none' ? 'transparent' : pr.color}
          stroke={pr.stroke || 'none'}
          strokeWidth={pr.stroke ? (pr.lw || 2) * q.scale / 90 : 0}
        />
      ) });
    } else if (pr.type === 'label') {
      const q = projectPoint(cam, pr.p[0], pr.p[1], pr.p[2], width, height);
      if (!q) return;
      painted.push({ z: pr.p[2] - 0.01, el: (
        <text
          key={`t${idx}`}
          x={q.x} y={q.y}
          fontSize={Math.max(8, (pr.size || 18) * q.scale / 90)}
          fill={pr.color || '#222'}
          textAnchor="middle"
          fontWeight={pr.weight || 600}
          fontFamily="Poppins, system-ui, sans-serif"
        >{pr.text}</text>
      ) });
    }
  });
  painted.sort((a, b) => b.z - a.z);
  return painted.map((p) => p.el);
}

// Screen-space face painting: billboarded onto the projected head anchor so
// expressions stay readable from any camera angle.
function paintFace(faceInfo, cam, width, height) {
  const q = projectPoint(cam, faceInfo.anchor[0], faceInfo.anchor[1], faceInfo.anchor[2], width, height);
  if (!q) return null;
  const u = q.scale / 90;
  const R = faceInfo.headR * u;
  const f = faceInfo.facing || 1;
  const fc = faceInfo.face || {};
  const eyeOpen = fc.eyeOpen !== undefined ? fc.eyeOpen : 1;
  const eyeDir = fc.eyeDir || 0;
  const browLift = (fc.browLift || 0) * R * 0.5;
  const browAngle = fc.browAngle || 0;
  const mouthOpen = fc.mouthOpen || 0;
  const mouth = fc.mouth || 'neutral';
  const els = [];
  const eyeY = -R * 0.1 - browLift * 0.3;
  for (const side of [-1, 1]) {
    const ex = side * R * 0.42 * (0.6 + 0.4 * f) + eyeDir * R * 0.12;
    els.push(<ellipse key={`ew${side}`} cx={q.x + ex} cy={q.y + eyeY} rx={R * 0.16} ry={R * 0.16 * eyeOpen} fill="#ffffff" />);
    els.push(<circle key={`ei${side}`} cx={q.x + ex + eyeDir * R * 0.06} cy={q.y + eyeY} r={R * 0.075 * Math.min(1, eyeOpen + 0.15)} fill="#20242b" />);
    const bx = q.x + side * R * 0.42 * (0.6 + 0.4 * f);
    const by = q.y + eyeY - R * 0.32 + browLift;
    els.push(<line
      key={`br${side}`}
      x1={bx - R * 0.14} y1={by - browAngle * R * 0.25 * side}
      x2={bx + R * 0.14} y2={by + browAngle * R * 0.25 * side}
      stroke={faceInfo.hair} strokeWidth={Math.max(1.2, R * 0.07)} strokeLinecap="round"
    />);
  }
  const my = q.y + R * 0.45;
  if (mouth === 'smile') {
    els.push(<path key="m" d={`M ${q.x - R * 0.28} ${my} Q ${q.x} ${my + R * (0.25 + mouthOpen * 0.3)} ${q.x + R * 0.28} ${my}`} stroke="#5b2928" strokeWidth={Math.max(1.4, R * 0.09)} fill="none" strokeLinecap="round" />);
  } else if (mouth === 'frown') {
    els.push(<path key="m" d={`M ${q.x - R * 0.28} ${my + R * 0.1} Q ${q.x} ${my - R * 0.12} ${q.x + R * 0.28} ${my + R * 0.1}`} stroke="#5b2928" strokeWidth={Math.max(1.4, R * 0.09)} fill="none" strokeLinecap="round" />);
  } else if (mouth === 'o' || mouthOpen > 0.35) {
    els.push(<ellipse key="m" cx={q.x} cy={my} rx={R * 0.14} ry={R * (0.08 + mouthOpen * 0.18)} fill="#5b2928" />);
  } else if (mouth === 'flat') {
    els.push(<line key="m" x1={q.x - R * 0.2} y1={my} x2={q.x + R * 0.2} y2={my} stroke="#5b2928" strokeWidth={Math.max(1.4, R * 0.08)} strokeLinecap="round" />);
  } else {
    els.push(<line key="m" x1={q.x - R * 0.2} y1={my} x2={q.x + R * 0.2} y2={my} stroke="#5b2928" strokeWidth={Math.max(1.2, R * 0.07)} strokeLinecap="round" opacity={0.8} />);
  }
  return <g>{els}</g>;
}

export const characterEngineDuration = (project) => projectDuration(project);

export const CharacterEngineVideo = ({project, audioSrc}) => {
  const frame = useCurrentFrame();
  const fps = (project && project.fps) || 30;
  const width = (project && project.width) || 1920;
  const height = (project && project.height) || 1080;
  if (!project || !project.scenes || !project.scenes.length) {
    return (
      <AbsoluteFill style={{background: '#101828', alignItems: 'center', justifyContent: 'center'}}>
        <div style={{color: '#eef2fa', fontFamily: 'Poppins, sans-serif', fontSize: 40}}>No project loaded</div>
      </AbsoluteFill>
    );
  }

  const tGlobal = frame / fps;
  const {scene, local} = sceneAt(project, tGlobal);
  const state = evaluateScene(project, scene, local);
  const cam = state.camera;

  const env = buildEnvironment(scene.environment, project.seed || 7);
  const prims = [...env.primitives];

  const faceInfos = [];
  const cast = (state.cast || []).slice().sort((a, b) => (b.z || 0) - (a.z || 0));
  for (const member of cast) {
    const built = buildCharacter(member, local);
    prims.push(...built.primitives);
    faceInfos.push(built.face);
  }

  const tr = scene.transition || {type: 'fade', dur: 0.5};
  const trT = Math.min(1, local / Math.max(0.05, tr.dur || 0.5));
  let opacity = tr.type === 'none' ? 1 : trT;
  let scale = 1;
  let clip = null;
  if (tr.type === 'zoomThrough') {
    scale = lerp(2.4, 1, trT);
    opacity = Math.min(1, trT * 2);
  } else if (tr.type === 'wipe') {
    clip = `inset(0 ${((1 - trT) * 100).toFixed(1)}% 0 0)`;
    opacity = 1;
  }

  const sky = env.sky || ['#e8edf2', '#f7f8fa'];

  return (
    <AbsoluteFill style={{background: env.theme ? env.theme.wall2 : '#fff'}}>
      {audioSrc ? <Audio src={audioSrc.startsWith('http') ? audioSrc : staticFile(audioSrc)} /> : null}
      <AbsoluteFill style={{opacity, transform: `scale(${scale})`, clipPath: clip, transformOrigin: 'center'}}>
        <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} style={{display: 'block'}}>
          <defs>
            <linearGradient id="ceSky" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={sky[0]} />
              <stop offset="100%" stopColor={sky[1]} />
            </linearGradient>
            <radialGradient id="ceVignette" cx="50%" cy="45%" r="75%">
              <stop offset="70%" stopColor="rgba(0,0,0,0)" />
              <stop offset="100%" stopColor="rgba(0,0,0,0.22)" />
            </radialGradient>
            <marker id="ceArrow" markerWidth="8" markerHeight="8" refX="6" refY="3" orient="auto">
              <path d="M0,0 L6,3 L0,6 z" fill="#c9455b" />
            </marker>
          </defs>
          <rect x={0} y={0} width={width} height={height} fill="url(#ceSky)" />
          {paintPrimitives(prims, cam, width, height)}
          {faceInfos.map((fi, i) => {
            const g = paintFace(fi, cam, width, height);
            return g ? <g key={`face${i}`}>{g}</g> : null;
          })}
          {(state.overlays || []).map((o, i) => {
            if (o.type === 'arrows' && Array.isArray(o.arrows)) {
              return o.arrows.map((ar, j) => {
                const a = projectPoint(cam, ar.from[0], ar.from[1], ar.from[2] || 0, width, height);
                const b = projectPoint(cam, ar.to[0], ar.to[1], ar.to[2] || 0, width, height);
                if (!a || !b) return null;
                return (
                  <g key={`ar${i}-${j}`} opacity={0.95}>
                    <line x1={b.x} y1={b.y} x2={a.x} y2={a.y} stroke={ar.color || '#c9455b'} strokeWidth={5} markerEnd="url(#ceArrow)" />
                    {ar.label ? (
                      <text x={(a.x + b.x) / 2} y={(a.y + b.y) / 2 - 12} fill={ar.color || '#c9455b'} fontSize={Math.min(width, height) * 0.024} fontWeight={700} textAnchor="middle" fontFamily="Poppins, sans-serif">{ar.label}</text>
                    ) : null}
                  </g>
                );
              });
            }
            if (o.type === 'formula' || o.type === 'title' || o.type === 'note') {
              const big = o.type !== 'note';
              const fs = big ? Math.min(width, height) * 0.06 : Math.min(width, height) * 0.032;
              return (
                <text
                  key={`ov${i}`}
                  x={width / 2}
                  y={o.type === 'title' ? height * 0.14 : height * 0.86}
                  textAnchor="middle"
                  fontFamily="Poppins, sans-serif"
                  fontWeight={big ? 800 : 600}
                  fontSize={fs}
                  fill={o.color || env.theme.accent}
                  stroke="rgba(255,255,255,.75)"
                  strokeWidth={2}
                  paintOrder="stroke"
                >{o.text}</text>
              );
            }
            return null;
          })}
          <rect x={0} y={0} width={width} height={height} fill="url(#ceVignette)" pointerEvents="none" />
        </svg>
      </AbsoluteFill>

      {(state.dialogue || []).map((d, i) => {
        const who = (project.characters || []).find((c) => c.id === d.who);
        const name = who ? who.name : d.who;
        return (
          <div
            key={`dlg${i}`}
            style={{
              position: 'absolute', left: '50%', bottom: height * 0.06,
              transform: 'translateX(-50%)', maxWidth: width * 0.78,
              background: 'rgba(13,28,48,.82)', color: '#fff',
              borderRadius: 14, padding: `${height * 0.012}px ${width * 0.018}px`,
              fontFamily: 'Poppins, sans-serif', fontSize: Math.min(width, height) * 0.03,
              textAlign: 'center',
            }}
          >
            <span style={{color: who ? who.shirt : '#f3c84b', fontWeight: 700}}>{name}: </span>
            {d.text}
          </div>
        );
      })}

      {project.brandLine ? (
        <div style={{
          position: 'absolute', left: width * 0.02, bottom: height * 0.025,
          background: 'rgba(13,28,48,.7)', color: '#fff', borderRadius: 10,
          padding: `${height * 0.006}px ${width * 0.01}px`,
          fontFamily: 'Poppins, sans-serif', fontWeight: 700,
          fontSize: Math.min(width, height) * 0.022, letterSpacing: 0.5,
          borderLeft: `4px solid ${env.theme.accent}`,
        }}>{project.brandLine}</div>
      ) : null}
    </AbsoluteFill>
  );
};

export default CharacterEngineVideo;
