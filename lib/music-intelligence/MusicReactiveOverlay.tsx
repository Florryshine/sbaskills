'use client';

import React from 'react';
import { AbsoluteFill, useCurrentFrame } from 'remotion';

type ReactiveData = {
  events?: Array<{ type: string; frame: number; strength?: number; label?: string }>;
  energy?: Array<{ frame: number; value: number }>;
};

export const MusicReactiveOverlay: React.FC<{
  data?: ReactiveData | null;
  accent?: string;
}> = ({ data, accent = '#F4C542' }) => {
  const frame = useCurrentFrame();
  if (!data?.events?.length && !data?.energy?.length) return null;

  const events = data?.events || [];
  let latestDownbeat: ReactiveData['events'][number] | undefined;
  let latestSection: ReactiveData['events'][number] | undefined;
  for (const event of events) {
    if (event.frame > frame) break;
    if (event.type === 'downbeat') latestDownbeat = event;
    if (event.type === 'section') latestSection = event;
  }
  const pulseAge = latestDownbeat ? frame - latestDownbeat.frame : 999;
  const pulse = pulseAge >= 0 && pulseAge <= 7 ? (1 - pulseAge / 8) * (latestDownbeat?.strength ?? 1) : 0;

  const energy = data?.energy || [];
  let level = 0;
  for (const point of energy) {
    if (point.frame > frame) break;
    level = point.value;
  }
  const barWidth = 8 + level * 24;

  return (
    <AbsoluteFill style={{ pointerEvents: 'none' }}>
      <svg width="100%" height="100%" viewBox="0 0 1000 1000" preserveAspectRatio="none">
        {pulse > 0.02 && <rect x="8" y="8" width="984" height="984" rx="18" fill="none" stroke={accent} strokeWidth={2 + pulse * 13} opacity={pulse * 0.48} />}
        <rect x="0" y="990" width="1000" height={barWidth} fill={accent} opacity={0.12 + level * 0.28} />
      </svg>
      {latestSection && frame - latestSection.frame < 18 && latestSection.label && (
        <div style={{
          position: 'absolute', top: '4%', left: '50%', transform: 'translateX(-50%)',
          padding: '5px 12px', borderRadius: 999, background: 'rgba(0,0,0,.48)',
          color: '#fff', fontSize: 12, fontWeight: 700, letterSpacing: 1.2,
          textTransform: 'uppercase', opacity: Math.max(0, 1 - (frame - latestSection.frame) / 18),
        }}>{latestSection.label}</div>
      )}
    </AbsoluteFill>
  );
};

export default MusicReactiveOverlay;
