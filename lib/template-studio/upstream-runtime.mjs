import { execFile } from 'node:child_process';
import { mkdtemp, writeFile, access, stat, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { getTemplateById } from './catalog.mjs';
import { validateUpstreamTemplateSpec } from './spec-contract.mjs';

const execFileAsync = promisify(execFile);
const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const UPSTREAM_ROOT = join(REPO_ROOT, 'vendor/claude-animation-skills');
const DEFAULT_RENDER_TIMEOUT_MS = 15 * 60 * 1000;

export function getUpstreamTemplateRuntime(templateId) {
  const template = getTemplateById(templateId);
  if (!template) return null;
  const skillDir = join(UPSTREAM_ROOT, 'skills', templateId);
  return Object.freeze({
    templateId,
    skillDir,
    skillFile: join(skillDir, 'SKILL.md'),
    buildFile: join(skillDir, 'build.py'),
    templateFile: join(skillDir, 'template.html'),
    sharedKitDir: join(UPSTREAM_ROOT, 'kit'),
    renderer: template.renderer,
    requiresThree: template.renderer === 'hyperframes-three',
  });
}

/**
 * Run the original upstream build.py/HyperFrames renderer. This deliberately
 * does not replace the original HTML/GSAP/Three.js implementation with SBA's
 * preview composition. It returns a real MP4 and contact sheet in an isolated
 * per-job workspace; the caller owns upload and cleanup.
 */
export async function buildUpstreamTemplate({
  templateId,
  spec: inputSpec,
  pythonBin = process.env.PYTHON_BIN || 'python3',
  timeout = DEFAULT_RENDER_TIMEOUT_MS,
}) {
  const runtime = getUpstreamTemplateRuntime(templateId);
  if (!runtime) throw new Error(`Unknown upstream template: ${templateId}`);
  const spec = validateUpstreamTemplateSpec(templateId, inputSpec);
  const boundedTimeout = Math.max(30_000, Math.min(Number(timeout) || DEFAULT_RENDER_TIMEOUT_MS, 30 * 60 * 1000));

  for (const file of [runtime.skillFile, runtime.buildFile, runtime.templateFile, join(runtime.sharedKitDir, 'anim.py'), join(runtime.sharedKitDir, 'vendor', 'gsap.min.js')]) {
    await access(file);
  }
  if (runtime.requiresThree) {
    await access(join(runtime.sharedKitDir, 'node_modules', 'three', 'build', 'three.module.js'));
  }

  const workDir = await mkdtemp(join(tmpdir(), `sba-template-${templateId}-`));
  const specPath = join(workDir, `${templateId}.json`);
  const outputPath = join(workDir, `${templateId}.mp4`);
  await writeFile(specPath, JSON.stringify({ ...spec, out: outputPath }), { encoding: 'utf8', flag: 'wx' });

  try {
    const { stdout = '', stderr = '' } = await execFileAsync(
      pythonBin,
      [runtime.buildFile, specPath],
      {
        cwd: runtime.skillDir,
        timeout: boundedTimeout,
        maxBuffer: 12 * 1024 * 1024,
        env: { ...process.env, PYTHONUNBUFFERED: '1' },
      },
    );
    const outputStat = await stat(outputPath).catch(() => null);
    if (!outputStat?.isFile() || outputStat.size < 1024) {
      throw new Error(`Upstream ${templateId} renderer exited without a valid MP4. ${stderr.slice(-3000)} ${stdout.slice(-3000)}`);
    }
    const contactSheetPath = outputPath.replace(/\.mp4$/i, '.sheet.jpg');
    const sheetStat = await stat(contactSheetPath).catch(() => null);
    return {
      templateId,
      renderer: runtime.renderer,
      outputPath,
      outputBytes: outputStat.size,
      contactSheetPath: sheetStat?.isFile() ? contactSheetPath : null,
      stdout,
      stderr,
      workDir,
    };
  } catch (error) {
    await rm(workDir, { recursive: true, force: true }).catch(() => {});
    throw error;
  }
}

export async function cleanupUpstreamTemplateBuild(build) {
  if (!build?.workDir) return;
  const resolved = resolve(build.workDir);
  const root = resolve(tmpdir());
  if (!resolved.startsWith(root + '/') || !resolved.includes('/sba-template-')) {
    throw new Error('Refusing to clean a path outside the isolated SBA template workspace.');
  }
  await rm(resolved, { recursive: true, force: true });
}
