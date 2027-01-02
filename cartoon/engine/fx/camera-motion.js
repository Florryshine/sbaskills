// Deterministic Ken Burns camera motion for the Cartoon Studio renderer.
// Every preset is bounded and eased so there are no abrupt jumps at scene cuts.
const clamp01 = (value) => Math.min(1, Math.max(0, value));
const smoothstep = (value) => { const p = clamp01(value); return p * p * (3 - 2 * p); };

export function cameraTransform(move, t, duration, width = 1080, height = 1920) {
  const p = clamp01(Number(t) / Math.max(0.001, Number(duration) || 0.001));
  const eased = smoothstep(p);
  const drift = Math.sin(p * Math.PI * 2) * width * 0.004;
  switch (move) {
    case 'zoom-in':
      return { scale: 1.04 + 0.14 * eased, tx: drift, ty: -height * 0.011 * eased };
    case 'zoom-out':
      return { scale: 1.18 - 0.14 * eased, tx: -drift, ty: height * 0.009 * eased };
    case 'pan-left':
      return { scale: 1.12, tx: width * 0.122 * (eased - 0.5) + drift, ty: height * 0.004 * Math.sin(p * Math.PI) };
    case 'pan-right':
      return { scale: 1.12, tx: -width * 0.122 * (eased - 0.5) - drift, ty: -height * 0.004 * Math.sin(p * Math.PI) };
    case 'none':
    default:
      // "none" means no authored move; retain a gentle cinematic drift by default.
      return { scale: 1.025 + 0.045 * eased, tx: width * 0.026 * (p - 0.5) + drift, ty: height * 0.0036 * Math.sin(p * Math.PI * 2) };
  }
}
