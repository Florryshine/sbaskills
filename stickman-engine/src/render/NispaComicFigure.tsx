/**
 * Nispa-inspired comic stick figure renderer.
 *
 * This is an alternate visual treatment for SBA's existing SkeletonFrame.
 * It deliberately shares the canonical rig, timeline, camera and viseme data;
 * it does not introduce a second animation or render pipeline.
 */
import React from 'react';
import { CharStyle, Emotion, SkeletonFrame } from '../rig/character';
import { Viseme } from './visemes';

type Point = [number, number];

function line(points: Point[], ink: string, width: number, key: string) {
  return <polyline key={key} points={points.map((p) => p.join(',')).join(' ')}
    fill="none" stroke={ink} strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" />;
}

function face({ head, facing, radius, emotion, mouth, ink, frameNo }: {
  head: Point; facing: 1 | -1; radius: number; emotion: Emotion;
  mouth?: Viseme; ink: string; frameNo: number;
}) {
  const [x, y] = head;
  const eyeY = y - radius * 0.12;
  const eyeA = x - facing * radius * 0.28;
  const eyeB = x + facing * radius * 0.25;
  const closed = Math.sin(frameNo * 0.17) > 0.995;
  const eye = (cx: number) => closed
    ? <path d={`M ${cx - 3} ${eyeY} q 3 3 6 0`} stroke={ink} strokeWidth={2.6} fill="none" strokeLinecap="round"/>
    : <circle cx={cx} cy={eyeY} r={2.8} fill={ink}/>;
  const my = y + radius * 0.38;
  const open = mouth && !['closed', 'M'].includes(mouth);
  let mouthShape: React.ReactNode;
  if (open || emotion === 'surprised' || emotion === 'fear') {
    mouthShape = <ellipse cx={x + facing * 2} cy={my} rx={open ? 3.5 : 4.2} ry={open ? 5.2 : 6.2} fill="none" stroke={ink} strokeWidth={2.4}/>;
  } else if (emotion === 'happy' || emotion === 'bigsmile' || emotion === 'proud') {
    mouthShape = <path d={`M ${x - facing * 6} ${my - 1} Q ${x} ${my + 7} ${x + facing * 7} ${my - 1}`} fill="none" stroke={ink} strokeWidth={2.5} strokeLinecap="round"/>;
  } else if (emotion === 'sad' || emotion === 'crying' || emotion === 'worried') {
    mouthShape = <path d={`M ${x - facing * 6} ${my + 2} Q ${x} ${my - 4} ${x + facing * 6} ${my + 2}`} fill="none" stroke={ink} strokeWidth={2.5} strokeLinecap="round"/>;
  } else {
    mouthShape = <path d={`M ${x - 5} ${my} L ${x + 5} ${my}`} stroke={ink} strokeWidth={2.4} strokeLinecap="round"/>;
  }
  return <g>{eye(eyeA)}{eye(eyeB)}{mouthShape}</g>;
}

export function NispaComicFigure({ style, frame, previousFrame, emotion, frameNo, mouth }: {
  style: CharStyle;
  frame: SkeletonFrame;
  previousFrame?: SkeletonFrame;
  emotion: Emotion;
  frameNo: number;
  mouth?: Viseme;
}) {
  const ink = style.ink || '#171717';
  const headR = Math.max(18, Math.min(29, style.headR * 0.58));
  const stroke = Math.max(5.5, Math.min(8, style.strokeW * 0.68));
  const dx = previousFrame ? frame.pel[0] - previousFrame.pel[0] : 0;
  const dy = previousFrame ? frame.pel[1] - previousFrame.pel[1] : 0;
  const speed = Math.hypot(dx, dy);
  const facing: 1 | -1 = dx < -0.4 ? -1 : dx > 0.4 ? 1 : (frame.head[0] >= frame.pel[0] ? 1 : -1);
  const airborne = Math.min(frame.ftL[1], frame.ftR[1]) < -8;
  const showSpeed = speed > 2.8;
  const speedLines = showSpeed ? [0, 1, 2].map((i) => {
    const yy = frame.pel[1] - 30 + i * 17;
    const length = Math.min(46, 12 + speed * 2.2);
    const startX = frame.pel[0] - facing * (48 + i * 5);
    return <path key={i} d={`M ${startX} ${yy} l ${-facing * length} 0`}
      stroke={ink} strokeWidth={2.6 - i * 0.35} strokeLinecap="round" opacity={0.52 - i * 0.1}/>;
  }) : null;
  const dust = airborne || showSpeed ? [0, 1, 2].map((i) => {
    const t = (frameNo * 0.19 + i * 1.9) % 1;
    return <circle key={i} cx={frame.pel[0] - facing * (22 + t * 26)}
      cy={2 - t * 13} r={2.5 + t * 2.5} fill="#9b8c7a" opacity={0.38 * (1 - t)}/>;
  }) : null;

  return (
    <g>
      <ellipse cx={frame.pel[0]} cy={4} rx={Math.max(18, 38 - Math.max(0, -Math.min(frame.ftL[1], frame.ftR[1])) * 0.25)}
        ry={5.5} fill="#171717" opacity={0.12}/>
      {speedLines}
      {line([frame.shL, frame.elL, frame.haL], ink, stroke, 'far-arm')}
      {line([frame.hipL, frame.knL, frame.ftL], ink, stroke, 'far-leg')}
      {line([frame.pel, frame.neck], ink, stroke * 1.12, 'torso')}
      <circle cx={frame.head[0]} cy={frame.head[1]} r={headR}
        fill="#fff" stroke={ink} strokeWidth={stroke * 0.82}/>
      {face({head:frame.head, facing, radius:headR, emotion, mouth, ink, frameNo})}
      {line([frame.hipR, frame.knR, frame.ftR], ink, stroke, 'near-leg')}
      {line([frame.shR, frame.elR, frame.haR], ink, stroke, 'near-arm')}
      <circle cx={frame.haL[0]} cy={frame.haL[1]} r={stroke * 0.68} fill="#fff" stroke={ink} strokeWidth={2.2}/>
      <circle cx={frame.haR[0]} cy={frame.haR[1]} r={stroke * 0.68} fill="#fff" stroke={ink} strokeWidth={2.2}/>
      <path d={`M ${frame.ftL[0] - 4} ${frame.ftL[1] + 3} q 9 5 19 0 M ${frame.ftR[0] - 4} ${frame.ftR[1] + 3} q 9 5 19 0`}
        stroke={ink} strokeWidth={stroke * 0.72} fill="none" strokeLinecap="round"/>
      {dust}
      {showSpeed && speed > 6 && <path d={`M ${frame.head[0] - facing * headR} ${frame.head[1] - 5} l ${-facing * 16} -8`}
        stroke="#e85d2a" strokeWidth={3} strokeLinecap="round"/>}
    </g>
  );
}

export default NispaComicFigure;
