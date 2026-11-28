// Keep character motion inside the visible composition on every supported aspect ratio.
export function characterX({ x, action, time, duration, width, height, scale = 1 }) {
  const stageWidth = Math.max(1, Number(width) || 1);
  const stageHeight = Math.max(1, Number(height) || 1);
  const characterScale = Math.max(0.1, Number(scale) || 1) * (stageHeight / 1500);
  const halfWidth = (200 * characterScale / stageWidth) * 1000;
  const minX = Math.min(500, halfWidth);
  const maxX = Math.max(500, 1000 - halfWidth);
  const origin = Math.min(maxX, Math.max(minX, Number(x) || 500));
  const distance = action === 'run' ? 240 : action === 'walk' ? 140 : 0;
  const seconds = Math.max(0, Number(duration) || 0);
  const progress = seconds > 0 ? Math.min(1, Math.max(0, Number(time) || 0) / seconds) : 0;
  const direction = origin > 500 ? -1 : 1;
  return Math.min(maxX, Math.max(minX, origin + distance * progress * direction));
}
