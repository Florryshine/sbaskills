#!/usr/bin/env node
import { cp, lstat, mkdir, access, symlink } from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { resolveUpstreamAnimationEngine, buildUpstreamAnimationRenderCommand } from '../../lib/story-animation/upstream-engine-runner.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const [action, engineId, targetArg, optionArg] = process.argv.slice(2);
const usage = 'Usage:\n  node scripts/animation-engines/upstream-runner.mjs init <stick-figure|zach-3d> <project-dir>\n  node scripts/animation-engines/upstream-runner.mjs render <stick-figure|zach-3d> <project-dir> [voice-or-audio-file]';

function run(command, args, cwd) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd, stdio: 'inherit', env: process.env });
    child.once('error', reject);
    child.once('close', code => code === 0 ? resolve() : reject(new Error(`${command} exited with code ${code}`)));
  });
}

async function exists(p) { try { await access(p); return true; } catch { return false; } }

if (!['init', 'render'].includes(action) || !engineId || !targetArg) {
  console.error(usage);
  process.exit(2);
}

const definition = resolveUpstreamAnimationEngine(engineId, repoRoot);
const projectDir = path.resolve(targetArg);

if (action === 'init') {
  const zachModules = path.join(definition.kitDir, 'node_modules');
  if (engineId === 'zach-3d' && !(await exists(zachModules))) {
    throw new Error(`Dependencies are not installed. Run: bash ${path.join(definition.kitDir, 'setup.sh')}`);
  }
  if (await exists(projectDir)) throw new Error(`Refusing to overwrite existing project: ${projectDir}`);
  await mkdir(path.dirname(projectDir), { recursive: true });
  await cp(definition.starterDir, projectDir, { recursive: true, errorOnExist: true });
  if (engineId === 'zach-3d') {
    await symlink(zachModules, path.join(projectDir, 'node_modules'), process.platform === 'win32' ? 'junction' : 'dir');
  }
  console.log(`Initialized ${engineId} project: ${projectDir}`);
  if (engineId === 'stick-figure') console.log('Edit script.json and web/shots.js, then run the render command.');
  else console.log('Edit src/shots.js; provide narration when rendering to mux an audio track.');
  process.exit(0);
}

if (!(await exists(projectDir))) throw new Error(`Project directory does not exist: ${projectDir}. Run init first.`);
if (engineId === 'stick-figure') {
  const command = buildUpstreamAnimationRenderCommand(engineId, projectDir, { repoRoot, voice: optionArg });
  await run(command.command, command.args, command.cwd);
  process.exit(0);
}

const modules = path.join(definition.kitDir, 'node_modules');
const projectModules = path.join(projectDir, 'node_modules');
if (!(await exists(projectModules))) {
  if (!(await exists(modules))) throw new Error(`Dependencies are not installed. Run: bash ${path.join(definition.kitDir, 'setup.sh')}`);
  await symlink(modules, projectModules, process.platform === 'win32' ? 'junction' : 'dir');
}
const command = buildUpstreamAnimationRenderCommand(engineId, projectDir, { repoRoot, fps: process.env.ANIMATION_FPS });
await run(command.command, command.args, command.cwd);
if (optionArg) {
  if (!(await exists(path.resolve(optionArg)))) throw new Error(`Narration file does not exist: ${optionArg}`);
  const finalPath = path.join(projectDir, `${path.basename(projectDir)}.mp4`);
  await run('ffmpeg', ['-y', '-i', command.output, '-i', path.resolve(optionArg), '-map', '0:v:0', '-map', '1:a:0', '-vf', 'scale=1080:1920:flags=lanczos', '-c:v', 'libx264', '-crf', '17', '-pix_fmt', 'yuv420p', '-af', 'apad,loudnorm=I=-14:TP=-1.5', '-c:a', 'aac', '-b:a', '192k', '-shortest', finalPath], projectDir);
  console.log(`Rendered video with narration: ${finalPath}`);
} else {
  console.log(`Rendered silent video: ${command.output}. Pass a narration file to mux audio.`);
}
