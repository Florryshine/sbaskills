// TextAnimationsVideo — the SBA Text Animation Video Engine composition.
//
// inputProps:
// {
//   scenes: [{ id, text, emphasis, durationSeconds, animationMode }]
//   preset: 'impact' | 'editorial' | 'neon' | 'minimal' | 'cinematic'
//   animation: 'auto' | 'pop' | 'wave' | 'slam' | 'bounce' | 'spin' | 'float' | 'drop' | 'rise'
//   brand: string
//   orientation: '9:16' | '16:9' | '1:1'
//   subtitles: boolean
//   audio: {
//     narration: { [sceneId]: { url, durationSeconds, words: [{word,start,end}] } }
//     musicUrl: string | null, musicVolume: number
//     sfx: { [sceneId]: [{ url, at, strength, durationSeconds }] }
//     narrationVolume: number
//   }
// }
//
// The same composition powers the admin live preview and the worker's MP4
// render: kinetic word-by-word typography, dynamic backgrounds, animated
// shapes, narration audio, word-highlighted captions and a music bed.

import React, { useMemo } from 'react';
import { AbsoluteFill, Audio, Sequence, useCurrentFrame, useVideoConfig, interpolate, spring, Easing, staticFile } from 'remotion';

export const TEXT_ANIMATION_PRESETS = [
  { id: 'impact', name: 'Impact', tag: 'Big, bold, punchy', accent: '#facc15', bg: '#071426' },
  { id: 'editorial', name: 'Editorial', tag: 'Clean, premium, dramatic', accent: '#f5a8a0', bg: '#171717' },
  { id: 'neon', name: 'Neon Rush', tag: 'Electric, fast, energetic', accent: '#67e8f9', bg: '#09051d' },
  { id: 'minimal', name: 'Minimal', tag: 'Sharp, modern, restrained', accent: '#a3e635', bg: '#101827' },
  { id: 'cinematic', name: 'Cinematic', tag: 'Slow build, huge payoff', accent: '#fbbf24', bg: '#111827' },
];

export const ANIMATION_MODES = ['auto', 'pop', 'wave', 'slam', 'bounce', 'spin', 'float', 'drop', 'rise'];

const clamp = { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' };
const WORD_COLORS = ['#ff4d6d', '#ffd166', '#06d6a0', '#4cc9f0', '#c77dff', '#f72585'];

function resolveAudioSrc(src) {
  if (typeof src === 'string' && src.startsWith('static:')) {
    return staticFile(src.slice('static:'.length));
  }
  return src;
}

function Word({ word, index, frame, accent, mode }) {
  const delay = index * (mode === 'cascade' ? 3 : mode === 'type' ? 2 : 4);
  const p = spring({
    frame: Math.max(0, frame - delay), fps: 30,
    config: { damping: mode === 'bounce' ? 7 : 13, stiffness: mode === 'bounce' ? 210 : 145, mass: 0.65 },
  });
  const opacity = interpolate(frame, [delay, delay + 6], [0, 1], clamp);
  const entrance = mode === 'drop' ? 'drop' : mode === 'slam' ? 'slam' : mode === 'rise' ? 'rise'
    : mode === 'bounce' ? 'bounce' : mode === 'wave' ? 'wave' : mode === 'spin' ? 'spin'
    : mode === 'float' ? 'float' : mode === 'pop' ? 'pop' : 'rise';
  const y = interpolate(p, [0, 1], [
    entrance === 'drop' ? -180 : entrance === 'rise' ? 150 : entrance === 'float' ? 55
      : entrance === 'wave' ? Math.sin((frame + index * 7) / 5) * 45 : 35, 0,
  ]);
  const scale = interpolate(p, [0, 1], [entrance === 'slam' ? 0.12 : entrance === 'pop' ? 0.35 : 0.65, 1]);
  const rotate = interpolate(p, [0, 1], [
    entrance === 'spin' ? index % 2 ? 180 : -180 : entrance === 'slam' ? -9
      : entrance === 'wave' ? Math.sin((frame + index * 8) / 6) * 8 : 0, 0,
  ]);
  const color = word.emphasis ? accent : WORD_COLORS[index % WORD_COLORS.length];
  return (
    <span style={{
      display: 'inline-block', marginRight: '.18em', opacity, color,
      transform: `translate3d(0,${y}px,0) scale(${scale}) rotate(${rotate}deg)`,
      transformOrigin: '50% 80%',
      textShadow: `0 5px 0 #0005, 0 0 30px ${color}66`,
      WebkitTextStroke: '1px #ffffff18',
    }}>{word.text}</span>
  );
}

function DynamicBackground({ preset, frame, index }) {
  const isNeon = preset.id === 'neon';
  const isEditorial = preset.id === 'editorial';
  const palette = ['#ff477e', '#ffd166', '#06d6a0', '#4cc9f0', '#b517ff'];
  const glow = palette[index % palette.length];
  const drift = interpolate(frame, [0, 90], [-4, 4], { ...clamp, easing: Easing.inOut(Easing.ease) });
  return (
    <>
      <AbsoluteFill style={{ background: preset.bg }} />
      <AbsoluteFill style={{
        background: isNeon ? 'radial-gradient(circle at 50% 45%, #421078 0%, #09051d 60%)'
          : isEditorial ? 'linear-gradient(135deg,#171717,#30202d)'
          : 'linear-gradient(135deg,#071426 0%,#172554 50%,#09051d 100%)',
      }} />
      <div style={{
        position: 'absolute', width: '85%', height: '45%', left: '8%', top: '25%', borderRadius: '50%',
        filter: 'blur(90px)', background: glow, opacity: 0.23,
        transform: `translateY(${drift * 3}px) scale(${1 + Math.sin(frame / 18) * 0.12})`,
      }} />
      <div style={{ position: 'absolute', width: '55%', height: '35%', right: '-12%', top: '-8%', borderRadius: '50%', filter: 'blur(70px)', background: '#ff477e', opacity: 0.22 }} />
      <div style={{ position: 'absolute', width: '50%', height: '35%', left: '-15%', bottom: '-5%', borderRadius: '50%', filter: 'blur(80px)', background: '#4cc9f0', opacity: 0.2 }} />
      {Array.from({ length: 12 }, (_, i) => (
        <div key={i} style={{
          position: 'absolute', width: 8 + (i % 3) * 5, height: 8 + (i % 3) * 5,
          borderRadius: i % 2 ? '50%' : 3, background: palette[i % palette.length], opacity: 0.45,
          top: `${12 + (i * 17) % 76}%`, left: `${5 + (i * 29) % 90}%`,
          transform: `rotate(${frame * 2 + i * 31}deg) translateY(${Math.sin(frame / 9 + i) * 12}px)`,
        }} />
      ))}
    </>
  );
}

const KineticScene = ({ scene, index, preset, brand, animation, orientation }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const words = String(scene.text || 'YOUR NEXT BIG IDEA').trim().split(/\s+/);
  const emphasis = String(scene.emphasis || '').toLowerCase();
  const reveal = interpolate(frame, [0, 16], [0, 1], clamp);
  const progress = interpolate(frame, [0, Math.max(1, (scene.durationSeconds || 2.5) * fps)], [0, 1], clamp);
  const mode = animation === 'auto'
    ? ['pop', 'wave', 'slam', 'bounce', 'spin', 'float', 'drop'][index % 7]
    : (scene.animationMode && scene.animationMode !== 'auto' ? scene.animationMode : animation);
  const isEditorial = preset.id === 'editorial';
  const isCinematic = preset.id === 'cinematic';
  const palette = ['#ff477e', '#ffd166', '#06d6a0', '#4cc9f0', '#b517ff'];
  const glow = palette[index % palette.length];
  const long = words.join(' ').length > 34;
  // Landscape videos get more horizontal room; portrait stays compact.
  const titleSize = orientation === '16:9' ? (long ? 64 : words.join(' ').length > 22 ? 84 : 104)
    : orientation === '1:1' ? (long ? 56 : words.join(' ').length > 22 ? 72 : 90)
    : (long ? 44 : words.join(' ').length > 22 ? 58 : 72);
  const wholeTextMotion = mode === 'float' ? Math.sin(frame / 10) * 16 : mode === 'wave' ? Math.sin(frame / 8) * 12 : 0;
  return (
    <AbsoluteFill style={{ color: '#fff', overflow: 'hidden', fontFamily: isEditorial ? 'Georgia,serif' : 'Arial Black,Impact,sans-serif' }}>
      <DynamicBackground preset={preset} frame={frame} index={index} />
      <div style={{
        position: 'absolute', top: '6%', left: '7%', right: '7%', display: 'flex', justifyContent: 'space-between',
        fontFamily: 'Arial,sans-serif', fontSize: 22, fontWeight: 900, letterSpacing: 4, color: '#fff',
        opacity: reveal, textShadow: '0 2px 12px #0008',
      }}>
        <span>{String(brand || '').toUpperCase()}</span>
        <span>{String(index + 1).padStart(2, '0')}</span>
      </div>
      <div style={{
        position: 'absolute', left: '4%', right: '4%', top: '16%', height: '68%', display: 'flex',
        alignItems: 'center', justifyContent: 'center', textAlign: 'center',
        fontSize: `min(15vw, ${titleSize}px)`, lineHeight: 0.88, fontWeight: 1000,
        letterSpacing: isEditorial ? '-.07em' : '-.065em', textTransform: isEditorial ? 'none' : 'uppercase',
        transform: `translateY(${wholeTextMotion}px) scale(${1 + Math.sin(frame / 16) * 0.012})`,
        filter: 'drop-shadow(0 12px 18px #0008)', overflow: 'visible',
      }}>
        <div style={{ maxWidth: '100%', width: '100%' }}>
          {words.map((w, i) => (
            <Word
              key={i}
              word={{ text: w, emphasis: Boolean(emphasis) && emphasis.includes(w.toLowerCase().replace(/[.,!?]/g, '')) }}
              index={i}
              frame={frame}
              accent={preset.accent}
              mode={mode}
            />
          ))}
        </div>
      </div>
      <div style={{ position: 'absolute', left: '8%', right: '8%', bottom: '13%', height: 7, borderRadius: 99, background: '#ffffff25', overflow: 'hidden' }}>
        <div style={{ height: '100%', width: `${progress * 100}%`, background: `linear-gradient(90deg,${palette.join(',')})`, borderRadius: 99 }} />
      </div>
      {isCinematic && (
        <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(0deg,#0009,transparent 35%,transparent 70%,#0007)', pointerEvents: 'none' }} />
      )}
      <div style={{ position: 'absolute', left: 0, right: 0, bottom: '5%', textAlign: 'center', color: glow, fontSize: 20, fontWeight: 700, letterSpacing: 2, opacity: reveal }}>
        {String(scene.kicker || '').toUpperCase()}
      </div>
    </AbsoluteFill>
  );
};

const CaptionTrack = ({ words, accent }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  if (!words?.length) return null;
  const seconds = frame / fps;
  const active = words.find((w) => seconds >= w.start && seconds < w.end);
  if (!active) return null;
  return (
    <div style={{
      position: 'absolute', left: '10%', right: '10%', bottom: '22%', textAlign: 'center',
      fontFamily: 'Arial,sans-serif', fontSize: 30, fontWeight: 700, color: '#ffffff',
      textShadow: '0 2px 12px #000a',
    }}>
      <span style={{ color: accent }}>{active.word}</span>
    </div>
  );
};

export const TextAnimationsVideo = ({
  scenes = [],
  preset = 'impact',
  animation = 'auto',
  brand = 'SHINEY BRAIN ACADEMY',
  orientation = '9:16',
  subtitles = true,
  audio = {},
}) => {
  const { fps } = useVideoConfig();
  const selected = useMemo(
    () => TEXT_ANIMATION_PRESETS.find((p) => p.id === preset) || TEXT_ANIMATION_PRESETS[0],
    [preset],
  );
  const narrationMap = audio.narration || {};
  const sfxMap = audio.sfx || {};

  const boundaries = useMemo(() => {
    let acc = 0;
    return (scenes || []).map((scene) => {
      const start = acc;
      acc += Number(scene.durationSeconds) || 2.5;
      return { start, end: acc, scene };
    });
  }, [scenes]);

  if (!scenes.length) {
    return (
      <AbsoluteFill style={{ background: selected.bg, justifyContent: 'center', alignItems: 'center', color: '#fff', fontSize: 44, fontWeight: 900 }}>
        Text Animation: no scenes yet
      </AbsoluteFill>
    );
  }

  const globalWords = subtitles
    ? boundaries.flatMap((b) => (narrationMap[b.scene.id]?.words || []).map((w) => ({ ...w, start: w.start + b.start, end: w.end + b.start })))
    : [];

  return (
    <AbsoluteFill style={{ background: selected.bg }}>
      {boundaries.map((b, i) => {
        const isLast = i === boundaries.length - 1;
        const durationFrames = Math.max(30, Math.round((Number(b.scene.durationSeconds) || 2.5) * fps)) + (isLast ? Math.round(0.5 * fps) : 0);
        const startFrame = Math.round(b.start * fps);
        const narration = narrationMap[b.scene.id];
        const sfxList = sfxMap[b.scene.id] || [];
        return (
          <Sequence key={b.scene.id || i} from={startFrame} durationInFrames={durationFrames} name={`scene-${i + 1}`}>
            <KineticScene
              scene={b.scene}
              index={i}
              preset={selected}
              brand={brand}
              animation={animation}
              orientation={orientation}
            />
            {narration?.url ? <Audio src={resolveAudioSrc(narration.url)} volume={audio.narrationVolume ?? 1} /> : null}
            {sfxList.map((s, si) => (
              <Sequence key={si} from={Math.max(0, Math.round((s.at || 0) * fps))} durationInFrames={Math.max(1, Math.round((s.durationSeconds || 0.5) * fps))} layout="none">
                <Audio src={resolveAudioSrc(s.url)} volume={Math.max(0.08, Math.min(1, s.strength ?? 0.7))} />
              </Sequence>
            ))}
          </Sequence>
        );
      })}
      {globalWords.length ? <CaptionTrack words={globalWords} accent={selected.accent} /> : null}
      {audio.musicUrl ? <Audio src={resolveAudioSrc(audio.musicUrl)} volume={audio.musicVolume ?? 0.7} /> : null}
    </AbsoluteFill>
  );
};

export default TextAnimationsVideo;
