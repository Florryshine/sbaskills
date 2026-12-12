import React from 'react';
import {AbsoluteFill, Audio, Sequence, useCurrentFrame, useVideoConfig} from 'remotion';

const INK = '#1f2937';
const PROPS = {classroom:'📚', city:'🏙️', rain:'🌧️', sunrise:'☀️', sprout:'🌱', roots:'🌳', soil:'⛰️', abstract:'💡'};

// Jointed rig on paper: distinct from Story Motion's filled character on dark scenery.
function Rig({action, t, color}) {
  const s = Math.sin(t * 8), walk = action === 'walk';
  const jump = action === 'bounce' ? -Math.abs(Math.sin(t * 5)) * 60 : 0;
  const x = walk ? Math.min(t * 90, 260) - 130 : 0;
  const right = action === 'wave' ? [110, -90 + s * 30] : action === 'point' ? [160, -40] : [70, 80 + (walk ? s * 40 : 0)];
  const left = action === 'grow' ? [-110, -90] : [-70, 80 - (walk ? s * 40 : 0)];
  const step = walk ? s * 50 : 0;
  return <g transform={`translate(${x} ${jump})`} stroke={INK} strokeWidth="14" strokeLinecap="round" fill="none">
    <circle cy={-130 + Math.sin(t * 2) * 4} r="62" fill="#fff"/>
    <path d={`M0 -68 V100 M0 -30 L${left} M0 -30 L${right} M0 100 L${-60 + step} 230 M0 100 L${60 - step} 230`}/>
    <path d="M-22 -105 Q0 -88 22 -105" strokeWidth="7"/>
    <path d="M-20 -142 v2 M20 -142 v2"/>
    <path d="M-30 -55 L30 -55" stroke={color}/>
  </g>;
}

function Shot({scene, project, index}) {
  const t = useCurrentFrame() / useVideoConfig().fps;
  const {width, height} = useVideoConfig();
  const zoom = 1 + Math.min(t, 8) * (index % 2 ? 0.012 : 0.004);
  const flip = index % 2 ? -1 : 1;
  const draw = Math.min(t / 0.8, 1);
  const narration = String(scene.narration || '');
  const accent = project.theme?.accent || '#f6c945';
  const visual = PROPS[scene.visual] || PROPS.abstract;
  const words = narration.split(/\s+/).filter(Boolean);
  const visibleWords = words.slice(0, Math.ceil(words.length * Math.min(1, t / Math.max(1, scene.duration - .5))));
  return <AbsoluteFill style={{background:'#fbf7ec', fontFamily:'"Comic Sans MS", cursive', color:INK}}>
    <svg viewBox={`0 0 ${width} ${height}`} style={{transform:`scale(${zoom})`}}>
      <path d={`M80 ${height * .72} Q${width / 2} ${height * .7} ${width - 80} ${height * .72}`} stroke={INK} strokeWidth="8" fill="none" pathLength="1" strokeDasharray="1" strokeDashoffset={1 - draw}/>
      <g transform={`translate(${width / 2 - flip * width * .16} ${height * .72 - 232})`}><Rig action={scene.action} t={t} color={accent}/></g>
      <text x={width / 2 + flip * width * .22} y={height * .48} textAnchor="middle" fontSize={180 * draw}>{visual}</text>
    </svg>
    <div style={{position:'absolute', top:'10%', left:60, right:60, textAlign:'center', fontSize:64, fontWeight:900}}>{scene.caption}</div>
    <div style={{position:'absolute', bottom:'7%', left:60, right:60, textAlign:'center', fontSize:34}}>{visibleWords.slice(-10).join(' ')}</div>
  </AbsoluteFill>;
}

export function StickFigureVideo({project}) {
  const {fps} = useVideoConfig();
  let from = 0;
  return <AbsoluteFill>{(project?.scenes || []).map((scene, index) => {
    const frames = Math.max(1, Math.round((Number(scene.duration) || 4) * fps)), start = from;
    from += frames;
    return <Sequence key={scene.id || index} from={start} durationInFrames={frames}>
      <Shot scene={scene} project={project || {}} index={index}/>
      {scene.audio && <Audio src={scene.audio}/>}
    </Sequence>;
  })}</AbsoluteFill>;
}
