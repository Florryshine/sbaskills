import { mkdir, copyFile, stat, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { buildUpstreamTemplate, cleanupUpstreamTemplateBuild } from '../lib/template-studio/upstream-runtime.mjs';

const specs = {
  kurzgesagt: { lines: ['How do planets form?', 'Dust gathers into worlds.', 'Gravity shapes the result.'], tag: 'SCIENCE TEST' },
  'dan-koe': { lines: ['small choices.', 'change the direction.'], depth: 7, seed: 5, light: false },
  breakdown: { title: 'Plant cell', subtitle: 'Six visible structures', labels: [['Cell wall','outer support'],['Cell membrane','selective barrier'],['Cytoplasm','cell fluid'],['Nucleus','genetic control'],['Vacuole','cell storage'],['Chloroplast','photosynthesis']], time: 'SBA', date: 'Renderer smoke test', accent: '#F08A5D' },
  graph: { label: 'Synthetic smoke-test data', values: [2,4,3,7,9], labels: ['A','B','C','D','E'], final: 9, prefix: '', suffix: ' units', decimals: 0, dark: false },
  'map-route': { destination: 'Test destination', minutes: 12, distance: 3.2, unit: 'km', places: ['Start','North','Central','South','Finish'], accent: '#2f7cf6', seed: 7 },
  'low-poly': { lines: ['a quiet moment', 'in a test scene'], sign: 'SBA TEST', prev: 'START', next: 'FINISH', snow: false },
  minecraft: { lines: ['build it well', 'at home'] },
  'minimalistic-graphics': { lines: ['small steps matter.', 'progress adds up.'], steps: 5, light: false },
  // 2 worlds is the software-GL-safe shape: each world cut compiles a heavy
  // procedural shader, and 3+ worlds crash SwiftShader's renderer (see the
  // engineering report). The contract itself allows 2-10 worlds.
  anthropic: { title: 'Keep going', worlds: ['steppe', 'sea'], grain: 1 },
  ps2: { title: 'MISSION PASSED', sub: 'home before bingo', prompt: 'Press ✕ to drift', plate: 'NANA', car: '#d8c49a', cardigan: '#e0568c', stars: 5 },
  roblox: { lines: ['the floor', 'is', 'LAVA'], oof: 'oof', board: ['NO', 'RUNNING'], hoodie: '#2f6bff', beanie: '#ffc928' },
  sims: { lines: ['New skill: Cooking', 'level 0'], needs: ['Hunger', 'Fun', 'Comfort', 'Energy'], wallpaper: 'teal', shirt: '#6a5136' },
  vox: { title: ['Why planes', 'avoid Tibet'], highlight: 'Tibet', label: 'avg 14,800 ft', region: 'TIBET', from: 'EUROPE', to: 'EAST ASIA', accent: '#ffd800', line: '#e0261c' },
};

const outputDir = path.resolve(process.env.TEMPLATE_SMOKE_OUTPUT_DIR || '/tmp/sba-template-studio-smoke');
await mkdir(outputDir, { recursive: true });
const manifest = [];
for (const [templateId, spec] of Object.entries(specs)) {
  let build;
  try {
    console.log(`[template-smoke] ${templateId}: starting original renderer`);
    build = await buildUpstreamTemplate({ templateId, spec, timeout: 30 * 60 * 1000 });
    const duration = Number(execFileSync(process.env.FFPROBE_BIN || 'ffprobe', [
      '-v','error','-show_entries','format=duration','-of','default=noprint_wrappers=1:nokey=1',build.outputPath,
    ], { encoding: 'utf8' }).trim());
    const file = path.join(outputDir, `${templateId}.mp4`);
    await copyFile(build.outputPath, file);
    const bytes = (await stat(file)).size;
    if (!Number.isFinite(duration) || duration <= 0 || bytes < 1024) throw new Error('Output failed MP4 duration/size verification.');
    if (build.contactSheetPath) await copyFile(build.contactSheetPath, path.join(outputDir, `${templateId}.sheet.jpg`));
    manifest.push({ templateId, renderer: build.renderer, durationSeconds: duration, bytes, output: path.basename(file) });
    console.log(`[template-smoke] ${templateId}: verified ${duration.toFixed(2)}s, ${bytes} bytes`);
  } finally {
    if (build) await cleanupUpstreamTemplateBuild(build);
  }
}
await writeFile(path.join(outputDir, 'manifest.json'), JSON.stringify({ generatedAt: new Date().toISOString(), renders: manifest }, null, 2));
console.log(`[template-smoke] PASS: ${manifest.length} original MP4s verified in ${outputDir}`);
