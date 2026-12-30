#!/usr/bin/env node
// Full local topic-to-video production run for Zach 3D:
//   topic -> LLM script -> LLM scene plan -> contract validation
//   -> variety audit + deterministic repair -> TTS narration -> audio alignment
//   -> procedural music/SFX -> engine render -> mix/mux/verify -> QC frames.
//
// The LLM stage uses the same production prompts and validators as the queue
// worker (lib/zach-3d/pipeline.mjs) with a pluggable provider. When
// ZAI_CHAT_PROVIDER=cli it shells out to the local `z-ai chat` CLI; any
// configured GEMINI/GROQ keys are used automatically otherwise via the
// standard llmFallbackChain.
//
//   node scripts/zach-3d-topic-to-video.mjs "The Structure of a Cell" \
//     [--out DIR] [--label cell] [--duration 60] [--aspect 16:9] [--mode topic]
//     [--no-tts] [--fast] [--provider cli|chain]
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { generateZachPackage } from '../lib/zach-3d/pipeline.mjs';
import { validateZachGenerationRequest } from '../lib/zach-3d/scene-contract.mjs';
import { auditZachPlanVariety, repairZachPlanVariety } from '../lib/zach-3d/variety-audit.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const args = process.argv.slice(2);
const topic = args.find(arg => !arg.startsWith('--'));
const flag = name => args.includes('--' + name);
const option = (name, fallback) => { const i = args.indexOf('--' + name); return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : fallback; };
if (!topic) { console.error('Usage: node scripts/zach-3d-topic-to-video.mjs "A topic" [--out DIR] [--label NAME] [--duration N] [--aspect 9:16|16:9|1:1] [--mode topic|question|story|script|explanation] [--no-tts] [--fast] [--provider cli|chain]'); process.exit(1); }
const outDir = path.resolve(option('out', path.join(ROOT, 'render-output', (option('label', 'topic-video')))));
const label = option('label', 'topic-video');
const provider = option('provider', 'cli');

const request = validateZachGenerationRequest({
  topic,
  inputMode: option('mode', 'topic'),
  durationSeconds: Number(option('duration', 60)),
  aspectRatio: option('aspect', '16:9'),
  resolution: option('resolution', '720p'),
  fps: 30,
  visualStyle: option('style', 'cinematic'),
  audience: option('audience', 'students and curious general audience'),
});
console.log('[topic-to-video] topic: "' + topic + '" | type: ' + request.productionType + ' | ' + request.durationSeconds + 's ' + request.aspectRatio);

// ---- LLM provider: the local z-ai chat CLI, or the production fallback chain ----
function chatOnce(prompt) {
  const outfile = '/tmp/zach-llm-' + Math.random().toString(36).slice(2) + '.json';
  const result = spawnSync('z-ai', ['chat', '--prompt', prompt, '--output', outfile], { encoding: 'utf8', timeout: 240000, maxBuffer: 32 * 1024 * 1024 });
  if (result.status !== 0) throw new Error('z-ai chat failed: ' + (result.stderr || result.stdout || '').slice(0, 400));
  const raw = spawnSync('cat', [outfile], { encoding: 'utf8' }).stdout || '{}';
  spawnSync('rm', ['-f', outfile]);
  return JSON.parse(raw);
}
const cliGenerate = async (stage, prompt, validate) => {
  let lastError = null;
  for (let attempt = 1; attempt <= 4; attempt++) {
    const feedback = lastError ? `\n\nYour previous attempt was rejected by the validator: "${lastError}". Fix exactly that problem and return the corrected JSON only.` : '';
    const response = chatOnce(prompt + feedback + '\nReturn ONLY the JSON object. No markdown fences, no commentary.');
    const text = response?.choices?.[0]?.message?.content || '';
    try {
      const parsed = JSON.parse(text.replace(/^```(?:json)?/m, '').replace(/```\s*$/m, '').trim());
      if (typeof validate === 'function') {
        if (validate(parsed)) return parsed;
        lastError = typeof validate.describe === 'function' ? validate.describe(parsed) : 'The validator rejected the result.';
      } else {
        return parsed;
      }
    } catch (error) {
      lastError = /JSON/.test(error.message) ? 'Output was not valid JSON: ' + text.slice(0, 160) : error.message;
    }
  }
  throw new Error(stage + ' generation failed after retries: ' + lastError);
};

const generateStructured = provider === 'chain' ? null : cliGenerate;

try {
  await mkdir(outDir, { recursive: true });
  const generated = await generateZachPackage({ request, generateStructured, onStage: null });
  const script = generated.script;
  console.log('[topic-to-video] script "' + script.title + '": ' + script.wordCount + ' words, est. '
    + script.estimatedDurationSeconds.toFixed(1) + 's, ' + script.beats.length + ' beats');

  let plan = generated.scenePlan;
  const audit = generated.varietyAudit || auditZachPlanVariety(plan);
  console.log('[topic-to-video] variety audit: score ' + audit.score
    + (audit.findings.length ? ', remaining findings: ' + audit.findings.map(f => f.issue).join(', ') : ', no findings'));
  console.log('[topic-to-video] variety repairs applied by the pipeline: ' + (generated.varietyRepairs?.length || 0));

  const planPath = path.join(outDir, label + '-scene-plan.json');
  await writeFile(planPath, JSON.stringify(plan, null, 2));
  await writeFile(path.join(outDir, label + '-script.json'), JSON.stringify(script, null, 2));
  console.log('[topic-to-video] saved plan + script to ' + outDir);
  if (!flag('plan-only')) {
    // ---- render through the standard production harness ----
    const harness = path.join(ROOT, 'scripts/zach-3d-render-plan.mjs');
    const renderArgs = ['--out', outDir, '--label', label];
    if (flag('no-tts')) renderArgs.push('--no-tts');
    if (flag('fast')) renderArgs.push('--fast');
    await new Promise((resolve, reject) => {
      const child = spawn(process.execPath, [harness, planPath, ...renderArgs], { cwd: ROOT, stdio: 'inherit' });
      child.once('error', reject);
      child.once('close', code => code === 0 ? resolve() : reject(new Error('render harness exited with code ' + code)));
    });
    console.log('[topic-to-video] COMPLETE: ' + path.join(outDir, label + '.mp4'));
  } else {
    console.log('[topic-to-video] plan-only mode: plan and script saved, render skipped.');
  }
} catch (error) {
  console.error('[topic-to-video] FAILED: ' + error.message);
  process.exit(1);
}
