// Deterministic Ken Burns camera motion for the Cartoon Studio renderer.
// Every preset is bounded and eased so there are no abrupt jumps at scene cuts.
const clamp01 = (value) => Math.min(1, Math.max(0, value));
const smoothstep = (value) => { const p = clamp01(value); return p * p * (3 - 2 * p); };

export function cameraTransform(move, t, duration) {
  const p = clamp01(Number(t) / Math.max(0.001, Number(duration) || 0.001));
  const eased = smoothstep(p);
  const drift = Math.sin(p * Math.PI * 2) * 5;
  switch (move) {
    case 'zoom-in':
      return { scale: 1.04 + 0.14 * eased, tx: drift, ty: -22 * eased };
    case 'zoom-out':
      return { scale: 1.18 - 0.14 * eased, tx: -drift, ty: 18 * eased };
    case 'pan-left':
      return { scale: 1.12, tx: 132 * (eased - 0.5) + drift, ty: 8 * Math.sin(p * Math.PI) };
    case 'pan-right':
      return { scale: 1.12, tx: -132 * (eased - 0.5) - drift, ty: -8 * Math.sin(p * Math.PI) };
    case 'none':
    default:
      // "none" means no authored move; retain a gentle cinematic drift by default.
      return { scale: 1.025 + 0.045 * eased, tx: 28 * (p - 0.5) + drift, ty: 7 * Math.sin(p * Math.PI * 2) };
  }
}
