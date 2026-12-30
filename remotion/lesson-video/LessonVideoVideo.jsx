// remotion/lesson-video/LessonVideoVideo.jsx
//
// Lesson Video Engine — the native flat-vector explainer renderer.
//
// Implements the 12-scene grammar researched from the four FuseSchool
// reference videos (research/video-analyses.md): flat saturated colour
// fields that change per scene, one concept per frame, colour-coded
// quantities, pill labels, progressive diagram builds, count-up stats,
// VS dividers, icon-badge roadmaps, static camera with element motion.
//
// Deterministic contract (the whiteboard/visual-learning principle):
// the composition does ZERO layout math beyond frame interpolation —
// every duration, position and colour comes in on the timeline JSON the
// worker builds, so the @remotion/player preview equals the render.

import React from 'react';
import {
  AbsoluteFill, Audio, Easing, interpolate, Sequence, spring, useCurrentFrame, useVideoConfig,
} from 'remotion';
import { lessonAspectSize } from '../../lib/lesson-video/schema.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const FONT = '"Arial", "Helvetica Neue", sans-serif';

function sceneBackground(scene, palette, index) {
  if (scene.background) return scene.background;
  // Rotate through the palette families so scene boundaries reset attention.
  const rotation = [palette.background, palette.secondary, palette.highlight, palette.accent];
  return rotation[index % rotation.length];
}

function darken(hex, amount = 0.25) {
  const m = /^#([0-9a-f]{6})$/i.exec(hex || '');
  if (!m) return '#000000';
  const n = parseInt(m[1], 16);
  const r = clamp(Math.round(((n >> 16) & 255) * (1 - amount)), 0, 255);
  const g = clamp(Math.round(((n >> 8) & 255) * (1 - amount)), 0, 255);
  const b = clamp(Math.round((n & 255) * (1 - amount)), 0, 255);
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, '0')}`;
}
function withAlpha(hex, alpha) {
  const m = /^#([0-9a-f]{6})$/i.exec(hex || '');
  if (!m) return `rgba(0,0,0,${alpha})`;
  const n = parseInt(m[1], 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
}

function Pill({ label, color, bg, frame, delay, scale = 1 }) {
  const pop = spring({ frame: frame - delay, fps: 30, config: { damping: 14, stiffness: 160 } });
  return (
    <div
      style={{
        display: 'inline-block',
        padding: `${14 * scale}px ${26 * scale}px`,
        borderRadius: 999,
        background: bg,
        color,
        fontWeight: 900,
        fontSize: 34 * scale,
        letterSpacing: 2,
        fontFamily: FONT,
        transform: `scale(${clamp(pop, 0.4, 1)}) translateY(${(1 - clamp(pop, 0, 1)) * -14}px)`,
        opacity: clamp(pop, 0, 1),
      }}
    >
      {label}
    </div>
  );
}

// ---- Title: diagonal split + concept-badge roadmap ---------------------
function TitleScene({ scene, palette, project }) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = scene.title || {};
  const enter = spring({ frame, fps, config: { damping: 20 } });
  const diag = interpolate(frame, [0, 26], [-18, -6], { extrapolateRight: 'clamp', easing: Easing.out(Easing.cubic) });
  return (
    <AbsoluteFill>
      {/* teaser of a teaching scene behind, dimmed */}
      <AbsoluteFill style={{ background: darken(palette.background, 0.4) }} />
      <div
        style={{
          position: 'absolute', top: 0, bottom: 0, left: '38%',
          width: '62%', background: palette.accent,
          transform: `skewX(${diag}deg) translateX(${interpolate(frame, [0, 30], [80, 0], { extrapolateRight: 'clamp' })}px)`,
        }}
      />
      <div style={{ position: 'absolute', left: '7%', top: '30%', width: '44%', color: palette.text, fontFamily: FONT }}>
        <div style={{ fontSize: 30, fontWeight: 800, letterSpacing: 10, color: palette.text, opacity: 0.85, transform: `translateY(${(1 - enter) * 30}px)` }}>
          {t.subjectTag || 'LESSON'}
        </div>
        <div style={{ fontSize: 92, fontWeight: 950, lineHeight: 1.0, marginTop: 24, letterSpacing: 2, transform: `translateY(${(1 - enter) * 60}px)`, opacity: enter }}>
          {t.headline}
        </div>
        <div style={{ marginTop: 46, display: 'flex', flexDirection: 'column', gap: 14, alignItems: 'flex-start' }}>
          {(t.badges || []).slice(0, 4).map((badge, i) => (
            <Pill key={i} label={badge} color={darken(palette.background, 0.45)} bg={palette.text} frame={frame} delay={14 + i * 8} />
          ))}
        </div>
      </div>
      <div style={{ position: 'absolute', right: '6%', top: '8%', fontSize: 24, fontWeight: 900, color: darken(palette.background, 0.5), letterSpacing: 4, fontFamily: FONT, opacity: enter }}>
        SHINEY BRAIN ACADEMY
      </div>
    </AbsoluteFill>
  );
}

// ---- Hook: the curiosity gap ------------------------------------------
function HookScene({ scene, palette }) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const h = scene.hook || {};
  const pulse = 1 + Math.sin(frame / fps * 3.2) * 0.02;
  const enter = spring({ frame, fps, config: { damping: 16 } });
  const accentAt = Math.round(fps * 1.1);
  return (
    <AbsoluteFill style={{ background: palette.background, justifyContent: 'center', alignItems: 'center' }}>
      <div
        style={{
          transform: `scale(${pulse}) translateY(${(1 - enter) * 40}px)`,
          color: palette.text, textAlign: 'center', fontFamily: FONT, padding: '0 8%',
        }}
      >
        <div style={{ fontSize: 76, fontWeight: 950, lineHeight: 1.05, letterSpacing: 1 }}>
          {h.question}
        </div>
        {h.accentWord ? (
          <div style={{ marginTop: 26 }}>
            {frame > accentAt ? (
              <Pill label={h.accentWord.toUpperCase()} color={palette.text} bg={palette.highlight} frame={frame} delay={accentAt} scale={1.2} />
            ) : null}
          </div>
        ) : null}
      </div>
      <QuestionMarkGlyph palette={palette} frame={frame} fps={fps} />
    </AbsoluteFill>
  );
}
function QuestionMarkGlyph({ palette, frame, fps }) {
  const wobble = Math.sin(frame / fps * 2.4) * 8;
  return (
    <div
      style={{
        position: 'absolute', right: '8%', bottom: '12%', fontSize: 210, fontWeight: 950,
        color: withAlpha(palette.text, 0.16), fontFamily: FONT,
        transform: `rotate(${wobble * 0.12}deg) translateX(${wobble}px)`,
      }}
    >
      ?
    </div>
  );
}

// ---- Statement: giant definition ---------------------------------------
function StatementScene({ scene, palette }) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const s = scene.statement || {};
  const enter = spring({ frame, fps, config: { damping: 18 } });
  const words = String(s.headline || '').split(/\s+/);
  return (
    <AbsoluteFill style={{ background: palette.secondary, justifyContent: 'center', alignItems: 'center' }}>
      <div style={{ textAlign: 'center', fontFamily: FONT, color: palette.text, padding: '0 7%' }}>
        {words.map((word, i) => {
          const w = word.toUpperCase();
          const isAccent = s.accentWord && w.includes(String(s.accentWord).toUpperCase());
          const wordDelay = 4 + i * 3;
          const wordSpring = spring({ frame: frame - wordDelay, fps, config: { damping: 15 } });
          return (
            <span
              key={i}
              style={{
                display: 'inline-block', margin: '0 12px',
                fontSize: isAccent ? 108 : 84, fontWeight: 950, lineHeight: 1.05,
                color: isAccent ? palette.accent : palette.text,
                opacity: clamp(wordSpring, 0, 1),
                transform: `translateY(${(1 - clamp(wordSpring, 0, 1)) * 40}px)`,
              }}
            >
              {w}
            </span>
          );
        })}
        {(s.badges || []).length ? (
          <div style={{ marginTop: 44, display: 'flex', gap: 18, justifyContent: 'center' }}>
            {s.badges.slice(0, 3).map((b, i) => (
              <Pill key={i} label={b} color={palette.text} bg={withAlpha(palette.text, 0.14)} frame={frame} delay={18 + i * 7} />
            ))}
          </div>
        ) : null}
      </div>
      <div style={{ position: 'absolute', bottom: 0, left: 0, right: 0, height: 12, background: palette.accent, transform: `scaleX(${enter})`, transformOrigin: 'left' }} />
    </AbsoluteFill>
  );
}

// ---- Diagram: colour-coded parts + arrows progressive build ------------
function DiagramScene({ scene, palette, project }) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const d = scene.diagram || {};
  const nodes = d.nodes || [];
  const arrows = d.arrows || [];
  const quantityColor = (label) => {
    const q = (project.quantities || []).find((x) => String(label).toUpperCase().includes(x.label));
    return q ? q.color : null;
  };
  return (
    <AbsoluteFill style={{ background: palette.background }}>
      <svg viewBox="0 0 1000 1000" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }}>
        {arrows.map((arrow, i) => {
          const from = nodes.find((n) => n.id === arrow.from);
          const to = nodes.find((n) => n.id === arrow.to);
          if (!from || !to) return null;
          const delay = 20 + i * 10;
          const draw = clamp((frame - delay) / 22, 0, 1);
          const mx = (from.x + to.x) / 2 + (from.y === to.y ? 0 : 70);
          const my = (from.y + to.y) / 2;
          const path = arrow.curve === 'straight'
            ? `M${from.x} ${from.y} L${to.x} ${to.y}`
            : `M${from.x} ${from.y} Q${mx} ${my} ${to.x} ${to.y}`;
          const arrowColor = quantityColor(arrow.label) || palette.text;
          return (
            <g key={`arrow-${i}`} opacity={0.92}>
              <path
                d={path} fill="none" stroke={arrowColor} strokeWidth={7}
                strokeLinecap="round" strokeDasharray="1000" strokeDashoffset={1000 * (1 - draw)}
              />
              {frame > delay + 20 ? (
                <circle cx={to.x} cy={to.y} r={11} fill={arrowColor} transform={`translate(0,0)`} />
              ) : null}
              {arrow.label && frame > delay + 12 ? (
                <text x={mx} y={my - 16} fill={palette.text} fontSize={30} fontWeight={800} textAnchor="middle" fontFamily={FONT}>
                  {arrow.label}
                </text>
              ) : null}
            </g>
          );
        })}
        {nodes.map((node, i) => {
          const delay = 5 + i * 9;
          const pop = spring({ frame: frame - delay, fps, config: { damping: 13 } });
          const color = quantityColor(node.label) || palette[node.color] || palette.accent;
          return (
            <g key={node.id} transform={`translate(${node.x} ${node.y}) scale(${clamp(pop, 0.3, 1)})`} opacity={clamp(pop, 0, 1)}>
              {node.pill ? (
                <rect x={-95} y={-30} width={190} height={60} rx={30} fill={color} />
              ) : (
                <circle cx={0} cy={0} r={54} fill={color} />
              )}
              <text x={0} y={9} fill={palette.text} fontSize={34} fontWeight={900} textAnchor="middle" fontFamily={FONT}>
                {node.label}
              </text>
            </g>
          );
        })}
      </svg>
      {d.flowLabel ? (
        <div style={{ position: 'absolute', left: 0, right: 0, bottom: '12%', textAlign: 'center', fontFamily: FONT, opacity: clamp((frame - 30) / 12, 0, 1) }}>
          <Pill label={d.flowLabel} color={palette.text} bg={withAlpha(palette.text, 0.16)} frame={frame} delay={30} />
        </div>
      ) : null}
    </AbsoluteFill>
  );
}

// ---- Process: numbered steps, reading-direction ------------------------
function ProcessScene({ scene, palette }) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const steps = (scene.process && scene.process.steps) || [];
  const stepDelay = 10;
  return (
    <AbsoluteFill style={{ background: palette.secondary, justifyContent: 'center', padding: '0 9%' }}>
      <div style={{ display: 'flex', flexDirection: 'row', gap: 34, alignItems: 'stretch', justifyContent: 'center' }}>
        {steps.slice(0, 6).map((step, i) => {
          const springIn = spring({ frame: frame - stepDelay - i * 12, fps, config: { damping: 15 } });
          return (
            <div key={i} style={{ flex: '0 1 auto', textAlign: 'center', opacity: clamp(springIn, 0, 1), transform: `translateY(${(1 - clamp(springIn, 0, 1)) * 60}px)` }}>
              <div style={{
                width: 120, height: 120, borderRadius: 999, background: palette.text,
                color: darken(palette.secondary, 0.4), display: 'flex', alignItems: 'center', justifyContent: 'center',
                fontSize: 54, fontWeight: 950, fontFamily: FONT, margin: '0 auto 20px',
              }}>
                {i + 1}
              </div>
              {step.emoji ? <div style={{ fontSize: 54, marginBottom: 10 }}>{step.emoji}</div> : null}
              <div style={{ color: palette.text, fontSize: 36, fontWeight: 800, fontFamily: FONT, lineHeight: 1.2, maxWidth: 260 }}>
                {step.text}
              </div>
              {i < steps.length - 1 ? (
                <div style={{
                  position: 'absolute', marginTop: 60,
                }} />
              ) : null}
            </div>
          );
        })}
      </div>
      <div style={{ position: 'absolute', bottom: '9%', left: '9%', right: '9%', height: 6, background: withAlpha(palette.text, 0.25), borderRadius: 6 }}>
        <div style={{ height: '100%', width: `${clamp(frame / 90, 0, 1) * 100}%`, background: palette.accent, borderRadius: 6 }} />
      </div>
    </AbsoluteFill>
  );
}

// ---- Compare: split-screen versus -------------------------------------
function CompareScene({ scene, palette, frame }) {
  const c = scene.compare || {};
  const split = clamp(interpolate(frame, [0, 20], [0, 1], { extrapolateRight: 'clamp' }), 0, 1);
  const slideIn = (side, i) => {
    const dir = side === 'left' ? -1 : 1;
    return {
      transform: `translateX(${(1 - split) * dir * 160}px)`,
      opacity: split,
    };
  };
  const Side = ({ side, data }) => (
    <div style={{
      flex: 1, padding: '6% 4%', display: 'flex', flexDirection: 'column', gap: 22,
      background: side === 'left' ? withAlpha(palette.highlight, 0.9) : withAlpha(palette.secondary, 0.95),
      ...slideIn(side),
    }}>
      <div style={{ fontFamily: FONT, fontSize: 40, fontWeight: 950, color: palette.text, letterSpacing: 3, textAlign: 'center' }}>
        {data.label}
      </div>
      {(data.points || []).map((point, i) => (
        <div key={i} style={{
          background: withAlpha(palette.text, 0.13), borderRadius: 18, padding: '16px 22px',
          color: palette.text, fontFamily: FONT, fontSize: 32, fontWeight: 700, lineHeight: 1.25,
        }}>
          {point}
        </div>
      ))}
    </div>
  );
  const vsSpring = spring({ frame: frame - 18, fps: 30, config: { damping: 11 } });
  return (
    <AbsoluteFill style={{ display: 'flex', flexDirection: 'row', background: palette.background }}>
      <Side side="left" data={c.left || { label: 'MYTH', points: [] }} />
      <div style={{ position: 'relative', width: 4, background: palette.text }} />
      <Side side="right" data={c.right || { label: 'TRUTH', points: [] }} />
      <div style={{
        position: 'absolute', left: '50%', top: '50%', transform: `translate(-50%,-50%) rotate(${(1 - clamp(vsSpring, 0, 1)) * -14}deg) scale(${clamp(vsSpring, 0.4, 1)})`,
        background: palette.accent, color: palette.text, borderRadius: 999, padding: '22px 34px',
        fontFamily: FONT, fontSize: 62, fontWeight: 950, boxShadow: `0 12px 60px ${withAlpha('#000000', 0.35)}`,
      }}>
        {c.versus || 'VS'}
      </div>
    </AbsoluteFill>
  );
}

// ---- Equation: colour-coded term-by-term build -------------------------
function EquationScene({ scene, palette, project }) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const eq = scene.equation || {};
  const colorFor = (term) => {
    const q = (project.quantities || []).find((x) => x.label === String(term.quantity || '').toUpperCase());
    return q ? q.color : palette.text;
  };
  return (
    <AbsoluteFill style={{ background: darken(palette.background, 0.18), justifyContent: 'center', alignItems: 'center' }}>
      <div style={{ fontFamily: FONT, textAlign: 'center' }}>
        {(eq.lines || []).slice(0, 3).map((line, li) => (
          <div key={li} style={{ display: 'flex', gap: 20, justifyContent: 'center', margin: '34px 0', flexWrap: 'wrap', padding: '0 6%' }}>
            {(line.terms || []).map((term, i) => {
              const delay = 8 + li * 26 + i * 7;
              const termSpring = spring({ frame: frame - delay, fps, config: { damping: 16 } });
              const isOperator = /^[+\-=×÷×]/.test(String(term.text).trim()) || String(term.text).trim().length <= 1;
              return (
                <div key={i} style={{
                  opacity: clamp(termSpring, 0, 1),
                  transform: `translateY(${(1 - clamp(termSpring, 0, 1)) * 44}px) scale(${clamp(termSpring, 0.5, 1)})`,
                }}>
                  {term.pill && !isOperator ? (
                    <div style={{
                      minWidth: 110, padding: '18px 30px', borderRadius: 999,
                      background: colorFor(term), color: palette.text,
                      fontSize: 62, fontWeight: 950, textAlign: 'center',
                    }}>
                      {term.text}
                    </div>
                  ) : (
                    <div style={{ fontSize: 62, fontWeight: 900, color: withAlpha(palette.text, 0.85), padding: '18px 4px', minWidth: 30, textAlign: 'center' }}>
                      {term.text}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ))}
      </div>
      <div style={{ position: 'absolute', bottom: '10%', fontFamily: FONT, color: withAlpha(palette.text, 0.75), fontSize: 26, letterSpacing: 4 }}>
        {project.quantities && project.quantities.length ? project.quantities.map((q) => (
          <span key={q.label} style={{ margin: '0 16px' }}>
            <span style={{ display: 'inline-block', width: 20, height: 20, borderRadius: 6, background: q.color, marginRight: 8 }} />
            {q.label}
          </span>
        )) : null}
      </div>
    </AbsoluteFill>
  );
}

// ---- Character: flat-vector demonstration beat -------------------------
function CharacterScene({ scene, palette }) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const c = scene.character || {};
  const t = frame / fps;
  const walking = /run|walk|move|go|push/.test(String(c.concept || '').toLowerCase());
  const stride = walking ? Math.sin(t * 7) * 30 : 0;
  const bob = walking ? Math.abs(Math.sin(t * 7)) * 10 : Math.sin(t * 2) * 4;
  const pointing = /point|show|indic/.test(String(c.concept || '').toLowerCase());
  const pushing = /push|press|force/.test(String(c.concept || '').toLowerCase());
  return (
    <AbsoluteFill style={{ background: palette.accent }}>
      <svg viewBox="0 0 1000 600" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }}>
        <rect y={430} width={1000} height={180} fill={withAlpha('#000000', 0.22)} />
        <ellipse cx={500} cy={448} rx={210} ry={20} fill={withAlpha('#000000', 0.28)} />
        <g transform={`translate(${500 + stride} ${330 - bob})`}>
          {/* chunky flat-vector figure, faceless-adjacent (reference style) */}
          <path d="M-8 40 Q-16 96 -10 128 L10 128 Q18 92 8 40 Z" fill={palette.background} />
          <path d="M-10 128 L-46 196 M10 128 L46 196" stroke={palette.background} strokeWidth={17} strokeLinecap="round" fill="none" />
          <path d={`M-8 62 L-52 ${pushing ? 108 : 112} M8 62 L${pointing ? 74 : 52} ${pointing ? 18 : 112}`} stroke={palette.background} strokeWidth={17} strokeLinecap="round" fill="none" />
          {pushing ? <path d="M-52 108 L-96 96" stroke={palette.background} strokeWidth={17} strokeLinecap="round" /> : null}
          {pointing ? <circle cx={78} cy={12} r={9} fill={palette.highlight} /> : null}
          <circle cx={0} cy={0} r={34} fill={palette.background} />
          <circle cx={-11} cy={-4} r={4.6} fill="#101827" />
          <circle cx={11} cy={-4} r={4.6} fill="#101827" />
          <path d={`M-10 12 Q0 ${Math.sin(t * 2) > 0 ? 22 : 4} 10 12`} stroke="#101827" strokeWidth={3.4} fill="none" strokeLinecap="round" />
        </g>
        {pushing ? (
          <g transform={`translate(${500 + stride + 130} ${330})`}>
            <rect x={-40} y={-60} width={84} height={84} rx={10} fill={palette.highlight} stroke={darken(palette.highlight, 0.3)} strokeWidth={6} />
            <text x={2} y={-8} textAnchor="middle" fontSize={34} fontFamily={FONT} fontWeight={900} fill={palette.text}>?</text>
          </g>
        ) : null}
      </svg>
      <div style={{ position: 'absolute', left: 0, right: 0, bottom: '11%', textAlign: 'center', fontFamily: FONT }}>
        <div style={{ display: 'inline-block', background: withAlpha(palette.background, 0.85), color: palette.text, borderRadius: 999, padding: '18px 36px', fontSize: 38, fontWeight: 800 }}>
          {c.concept}
        </div>
      </div>
    </AbsoluteFill>
  );
}

// ---- Stat: count-up + mandatory source ---------------------------------
function StatScene({ scene, palette }) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const s = scene.stat || {};
  const digits = parseFloat(String(s.number).replace(/[^0-9.]/g, '')) || 0;
  const count = Math.round(interpolate(frame, [6, 66], [0, digits], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: Easing.out(Easing.cubic) }));
  const enter = spring({ frame, fps, config: { damping: 18 } });
  return (
    <AbsoluteFill style={{ background: palette.highlight, justifyContent: 'center', alignItems: 'center' }}>
      <div style={{ textAlign: 'center', fontFamily: FONT, color: palette.text, transform: `scale(${clamp(enter, 0.6, 1)})` }}>
        <div style={{ fontSize: 150, fontWeight: 950, letterSpacing: 0 }}>
          {s.prefix || ''}
          {count.toLocaleString()}
          {s.suffix || ''}
        </div>
        <div style={{ fontSize: 52, fontWeight: 900, letterSpacing: 2, marginTop: 8 }}>{s.headline}</div>
        <div style={{
          marginTop: 40, display: 'inline-block', background: withAlpha(palette.text, 0.18), borderRadius: 12,
          padding: '12px 24px', fontSize: 26, fontWeight: 600, opacity: clamp((frame - 40) / 12, 0, 1),
        }}>
          Source: {s.source}
        </div>
      </div>
    </AbsoluteFill>
  );
}

// ---- Map: route draw + waypoints / timeline ----------------------------
function MapScene({ scene, palette }) {
  const frame = useCurrentFrame();
  const m = scene.map || {};
  const route = m.route || [];
  const timeline = m.timeline || [];
  const drawT = clamp(frame / 70, 0, 1);
  return (
    <AbsoluteFill style={{ background: palette.secondary }}>
      <svg viewBox="0 0 1000 1000" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }}>
        {m.region ? (
          <text x={500} y={90} textAnchor="middle" fill={palette.text} fontSize={54} fontWeight={950} fontFamily={FONT} opacity={clamp((frame - 4) / 10, 0, 1)}>
            {String(m.region).toUpperCase()}
          </text>
        ) : null}
        {route.length >= 2 ? (
          <>
            <path
              d={`M${route[0].x} ${route[0].y} ${route.slice(1).map((p) => `L${p.x} ${p.y}`).join(' ')}`}
              fill="none" stroke={palette.accent} strokeWidth={10} strokeLinecap="round"
              strokeDasharray="2000" strokeDashoffset={2000 * (1 - drawT)}
            />
            {route.map((p, i) => {
              const appear = clamp((frame - 8 - i * 14) / 8, 0, 1);
              const isLast = i === route.length - 1;
              return (
                <g key={i} opacity={appear}>
                  <circle cx={p.x} cy={p.y} r={isLast ? 20 : 14} fill={isLast ? palette.highlight : palette.text} />
                  <text x={p.x} y={p.y - 34} textAnchor="middle" fill={palette.text} fontSize={32} fontWeight={800} fontFamily={FONT}>
                    {p.label}
                  </text>
                </g>
              );
            })}
          </>
        ) : null}
      </svg>
      {timeline.length ? (
        <div style={{ position: 'absolute', left: 0, right: 0, bottom: '10%', display: 'flex', justifyContent: 'center', gap: 0 }}>
          {timeline.slice(0, 6).map((item, i) => {
            const appear = clamp((frame - 16 - i * 14) / 10, 0, 1);
            return (
              <div key={i} style={{ opacity: appear, transform: `translateY(${(1 - appear) * 30}px)`, textAlign: 'center', fontFamily: FONT, padding: '0 26px' }}>
                <div style={{ fontSize: 40, fontWeight: 950, color: palette.accent }}>{item.year}</div>
                <div style={{ width: 4, height: 30, background: withAlpha(palette.text, 0.4), margin: '10px auto' }} />
                <div style={{ fontSize: 27, color: palette.text, maxWidth: 220, lineHeight: 1.2, fontWeight: 700 }}>{item.label}</div>
              </div>
            );
          })}
        </div>
      ) : null}
    </AbsoluteFill>
  );
}

// ---- Recap: sequential check-draws -------------------------------------
function RecapScene({ scene, palette }) {
  const frame = useCurrentFrame();
  const items = (scene.recap && scene.recap.items) || [];
  return (
    <AbsoluteFill style={{ background: palette.background, justifyContent: 'center', padding: '0 10%' }}>
      <div style={{ fontFamily: FONT }}>
        <div style={{ fontSize: 56, fontWeight: 950, color: palette.text, letterSpacing: 4, marginBottom: 40 }}>REMEMBER THIS</div>
        {items.slice(0, 5).map((item, i) => {
          const delay = 12 + i * 14;
          const appear = clamp((frame - delay) / 10, 0, 1);
          const draw = clamp((frame - delay) / 16, 0, 1);
          return (
            <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 26, opacity: appear, transform: `translateX(${(1 - appear) * -40}px)`, marginBottom: 30 }}>
              <svg width={54} height={54} viewBox="0 0 54 54">
                <circle cx={27} cy={27} r={24} fill="none" stroke={palette.accent} strokeWidth={5} opacity={appear} />
                <path
                  d="M15 28 L24 37 L39 18" fill="none" stroke={palette.accent} strokeWidth={6}
                  strokeLinecap="round" strokeLinejoin="round"
                  strokeDasharray="46" strokeDashoffset={46 * (1 - draw)}
                />
              </svg>
              <div style={{ fontSize: 38, fontWeight: 800, color: palette.text, lineHeight: 1.25 }}>{item}</div>
            </div>
          );
        })}
      </div>
    </AbsoluteFill>
  );
}

// ---- Outro -------------------------------------------------------------
function OutroScene({ scene, palette }) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const o = scene.outro || {};
  const enter = spring({ frame, fps, config: { damping: 18 } });
  return (
    <AbsoluteFill style={{ background: darken(palette.background, 0.25), justifyContent: 'center', alignItems: 'center' }}>
      <div style={{ textAlign: 'center', fontFamily: FONT, transform: `translateY(${(1 - enter) * 40}px)`, opacity: enter }}>
        <div style={{ fontSize: 84, fontWeight: 950, color: palette.text, lineHeight: 1.05, padding: '0 8%' }}>{o.headline}</div>
        {o.cta ? <div style={{ marginTop: 36 }}><Pill label={o.cta} color={palette.text} bg={palette.accent} frame={frame} delay={20} scale={1.1} /></div> : null}
        <div style={{ marginTop: 60, fontSize: 26, fontWeight: 800, letterSpacing: 6, color: withAlpha(palette.text, 0.7) }}>
          SHINEY BRAIN ACADEMY
        </div>
      </div>
    </AbsoluteFill>
  );
}

// ---- Scene dispatcher + video root --------------------------------------
const SCENE_RENDERERS = {
  title: TitleScene, hook: HookScene, statement: StatementScene, diagram: DiagramScene,
  process: ProcessScene, compare: CompareScene, equation: EquationScene, character: CharacterScene,
  stat: StatScene, map: MapScene, recap: RecapScene, outro: OutroScene,
};

function SceneBody({ scene, project, palette, sceneIndex }) {
  const frame = useCurrentFrame();
  const Renderer = SCENE_RENDERERS[scene.type] || StatementScene;
  const bg = sceneBackground(scene, palette, sceneIndex);
  const RendererWithFrame = ({ scene, palette, project }) => {
    // Compare needs the raw frame (not spring-wrapped) for its slide math.
    if (scene.type === 'compare') return CompareScene({ scene, palette, project, frame });
    return <Renderer scene={scene} palette={palette} project={project} />;
  };
  return (
    <AbsoluteFill style={{ backgroundColor: bg }}>
      <RendererWithFrame scene={scene} palette={palette} project={project} />
      {scene.caption ? <CaptionBar text={scene.caption} palette={palette} /> : null}
      <SceneBadge index={sceneIndex} palette={palette} />
    </AbsoluteFill>
  );
}

function CaptionBar({ text, palette }) {
  const frame = useCurrentFrame();
  const appear = clamp(frame / 8, 0, 1);
  return (
    <div style={{
      position: 'absolute', bottom: '4%', left: '50%', transform: `translateX(-50%) translateY(${(1 - appear) * 24}px)`,
      background: withAlpha('#000000', 0.45), color: palette.text, borderRadius: 999,
      padding: '14px 34px', fontSize: 30, fontWeight: 800, fontFamily: FONT, opacity: appear,
      maxWidth: '84%', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
    }}>
      {text}
    </div>
  );
}

function SceneBadge({ index, palette }) {
  return (
    <div style={{
      position: 'absolute', top: '4%', right: '5%', fontSize: 24, fontWeight: 900,
      color: withAlpha(palette.text, 0.65), fontFamily: FONT, letterSpacing: 3,
    }}>
      {String(index + 1).padStart(2, '0')}
    </div>
  );
}

// Transition overlay between scenes: brief full-frame accent flash/wipe.
function Transition({ transition, palette }) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  if (transition === 'flash') {
    const flash = interpolate(frame, [0, 7], [0.85, 0], { extrapolateRight: 'clamp' });
    return <AbsoluteFill style={{ background: palette.text, opacity: flash }} />;
  }
  if (transition === 'wipe' || transition === 'slide' || transition === 'push') {
    const wipe = interpolate(frame, [0, 12], [1, 0], { extrapolateRight: 'clamp', easing: Easing.out(Easing.cubic) });
    return (
      <AbsoluteFill>
        <div style={{ position: 'absolute', top: 0, bottom: 0, left: 0, width: `${wipe * 100}%`, background: palette.accent }} />
      </AbsoluteFill>
    );
  }
  if (transition === 'iris' || transition === 'zoom') {
    const open = spring({ frame, fps, config: { damping: 16 } });
    return (
      <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center' }}>
        <div style={{
          width: `${(1 - clamp(open, 0, 1)) * 160}%`, height: `${(1 - clamp(open, 0, 1)) * 160}%`,
          background: palette.background, borderRadius: 999,
        }} />
      </AbsoluteFill>
    );
  }
  // fade / cut: nothing extra — the scene-level fade handles it.
  return null;
}

export function LessonVideoVideo({ project, timeline }) {
  const { fps } = useVideoConfig();
  const p = project || {};
  const palette = p.palette || {};
  const scenes = timeline?.scenes || p.scenes || [];
  let cursor = 0;
  const total = (timeline?.totalDurationSeconds) || scenes.reduce((sum, s) => sum + (Number(s.durationSeconds) || 8), 0);
  return (
    <AbsoluteFill style={{ background: darken(palette.background || '#5B4FA8', 0.4) }}>
      {scenes.map((scene, index) => {
        const duration = Number(
          timeline?.scenes?.[index]?.durationSeconds ?? scene.durationSeconds ?? 8,
        );
        const frames = Math.max(fps, Math.round(duration * fps));
        const from = cursor;
        cursor += frames;
        const audioUrl = timeline?.scenes?.[index]?.audioUrl;
        return (
          <Sequence key={scene.id || index} from={from} durationInFrames={frames}>
            <SceneWrapper scene={scene} project={p} palette={palette} index={index} frames={frames} />
            {audioUrl ? <Audio src={audioUrl} /> : null}
          </Sequence>
        );
      })}
    </AbsoluteFill>
  );
}

function SceneWrapper({ scene, project, palette, index, frames }) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const fade = interpolate(
    frame,
    [0, 8, frames - 8, frames],
    [0, 1, 1, scene.transition === 'cut' ? 1 : 0],
    { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' },
  );
  return (
    <>
      <AbsoluteFill style={{ opacity: fade }}>
        <SceneBody scene={scene} project={project} palette={palette} sceneIndex={index} />
      </AbsoluteFill>
      <Transition transition={scene.transition} palette={palette} />
    </>
  );
}

export function lessonVideoDurationFrames(project, timeline) {
  const scenes = timeline?.scenes || (project && project.scenes) || [];
  return Math.max(60, Math.round(scenes.reduce((sum, s) => sum + Number(timeline?.scenes ? s.durationSeconds : (s.durationSeconds || 8)), 0) * 30));
}

export const LESSON_VIDEO_COMPOSITION_ID = 'SBALessonVideo';
