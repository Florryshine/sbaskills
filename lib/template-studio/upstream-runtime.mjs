import { execFile } from 'node:child_process';
import { mkdtemp, writeFile, access, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { getTemplateById } from './catalog.mjs';
const execFileAsync = promisify(execFile);
const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const UPSTREAM_ROOT = join(REPO_ROOT, 'vendor/claude-animation-skills');
export function getUpstreamTemplateRuntime(templateId) {
  const template = getTemplateById(templateId);
  if (!template) return null;
  const skillDir = join(UPSTREAM_ROOT, 'skills', templateId);
  return { templateId, skillDir, skillFile: join(skillDir, 'SKILL.md'), buildFile: join(skillDir, 'build.py'), templateFile: join(skillDir, 'template.html'), sharedKitDir: join(UPSTREAM_ROOT, 'kit'), renderer: template.renderer, requiresThree: template.renderer === 'hyperframes-three' };
}
/** Run the original vendored builder. The caller owns workDir cleanup on success. */
export async function buildUpstreamTemplate({ templateId, spec, pythonBin = process.env.PYTHON_BIN || 'python3', timeout = 900_000 }) {
  const runtime = getUpstreamTemplateRuntime(templateId);
  if (!runtime) throw new Error(`Unknown upstream template: ${templateId}`);
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) throw new TypeError('spec must be a JSON object');
  for (const file of [runtime.skillFile, runtime.buildFile, runtime.templateFile]) await access(file);
  const workDir = await mkdtemp(join(tmpdir(), `sba-template-${templateId}-`));
  const specPath = join(workDir, `${templateId}.json`);
  const outputPath = join(workDir, `${templateId}.mp4`);
  try {
    const safeSpec = { ...spec };
    delete safeSpec.template;
    safeSpec.out = outputPath;
    await writeFile(specPath, JSON.stringify(safeSpec), 'utf8');
    const { stdout = '', stderr = '' } = await execFileAsync(pythonBin, [runtime.buildFile, specPath], { cwd: runtime.skillDir, timeout, maxBuffer: 8 * 1024 * 1024 });
    await access(outputPath);
    const contactSheetPath = outputPath.replace(/\.mp4$/i, '.sheet.jpg');
    try { await access(contactSheetPath); } catch { /* optional upstream contact sheet */ }
    return { templateId, outputPath, contactSheetPath, stdout, stderr, workDir };
  } catch (error) {
    await rm(workDir, { recursive: true, force: true }).catch(() => {});
    const detail = [error.message, error.stderr].filter(Boolean).join('\n').slice(-6000);
    throw new Error(`Original ${templateId} renderer failed: ${detail}`);
  }
}
