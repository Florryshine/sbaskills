import path from 'node:path';

export const UPSTREAM_ANIMATION_ENGINES = Object.freeze(['stick-figure', 'zach-3d']);

export function resolveUpstreamAnimationEngine(engineId, repoRoot) {
  if (!UPSTREAM_ANIMATION_ENGINES.includes(engineId)) {
    throw new Error(`Unsupported upstream animation engine: ${engineId || 'missing'}.`);
  }
  const vendorRoot = path.resolve(repoRoot, 'vendor/claude-animation-skills');
  const kitDir = path.join(vendorRoot, 'kit');
  const engineDir = engineId === 'stick-figure'
    ? path.join(vendorRoot, 'skills/stick-figure/engine')
    : path.join(vendorRoot, 'skills/zach-d-films/engine');
  return Object.freeze({
    engineId,
    vendorRoot,
    kitDir,
    engineDir,
    starterDir: engineId === 'stick-figure' ? path.join(engineDir, 'template') : engineDir,
    entrypoint: engineId === 'stick-figure' ? path.join(engineDir, 'make.sh') : path.join(engineDir, 'render.mjs'),
  });
}

export function buildUpstreamAnimationRenderCommand(engineId, projectDir, options = {}) {
  const project = path.resolve(projectDir);
  if (engineId === 'stick-figure') {
    const args = [path.join(resolveUpstreamAnimationEngine(engineId, options.repoRoot || process.cwd()).engineDir, 'make.sh'), project];
    if (options.voice) args.push(options.voice);
    return Object.freeze({ command: 'bash', args, cwd: project, output: path.join(project, `${path.basename(project)}.mp4`), audioMode: 'mixed' });
  }
  if (engineId === 'zach-3d') {
    const fps = Math.max(1, Math.min(60, Number(options.fps) || 30));
    return Object.freeze({ command: 'node', args: ['render.mjs', 'video', 'silent.mp4', String(fps)], cwd: project, output: path.join(project, 'silent.mp4'), audioMode: 'silent-unless-muxed' });
  }
  throw new Error(`Unsupported upstream animation engine: ${engineId || 'missing'}.`);
}
