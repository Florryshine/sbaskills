import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = (path) => readFile(new URL(path, import.meta.url), 'utf8');
const workerWorkflows = [
  '../.github/workflows/whiteboard-render.yml',
  '../.github/workflows/motion-graphics-worker.yml',
  '../.github/workflows/zach-3d-worker.yml',
  '../.github/workflows/stickman-worker.yml',
  '../.github/workflows/stickman-render.yml',
  '../.github/workflows/visual-learning-worker.yml',
  '../.github/workflows/cartoon-worker.yml',
  '../.github/workflows/tegaki-render.yml',
  '../.github/workflows/character-worker.yml',
  '../.github/workflows/upstream-template-worker.yml',
  '../.github/workflows/stick-figure-worker.yml',
  '../.github/workflows/music-worker.yml',
  '../.github/workflows/image-explainer-render-worker.yml',
  '../.github/workflows/image-explainer-narration-worker.yml',
  '../.github/workflows/template-studio-upstream-render.yml',
  '../.github/workflows/auto-story-video.yml',
];

test('all queue render workers receive the shared R2 configuration exactly once', async () => {
  for (const path of workerWorkflows) {
    const workflow = await read(path);
    assert.match(workflow, /^\s+VIDEO_STORAGE_PROVIDER: r2$/m, path);
    for (const key of ['R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'R2_BUCKET_NAME', 'R2_PUBLIC_BASE_URL']) {
      assert.equal((workflow.match(new RegExp('^\\s+' + key + ':', 'gm')) || []).length, 1, path + ' ' + key);
    }
    assert.match(workflow, /R2_BUCKET_NAME: \$\{\{ secrets\.R2_BUCKET_NAME \|\| 'sbavideo' \}\}/, path);
    assert.match(workflow, /R2_PUBLIC_BASE_URL: \$\{\{ secrets\.R2_PUBLIC_BASE_URL \|\| 'https:\/\/media\.shineybrainacademy\.com\.ng' \}\}/, path);
    assert.equal((workflow.match(/^\s+VIDEO_STORAGE_PROVIDER:/gm) || []).length, 1, path + ' duplicate provider key');
  }
});

test('Motion Graphics, Text Animation and Mixed Visual verify installed Remotion packages and install Chromium through the renderer API', async () => {
  for (const path of ['../.github/workflows/motion-graphics-worker.yml', '../.github/workflows/text-animation-worker.yml', '../.github/workflows/mixed-visual-worker.yml']) {
    const workflow = await read(path);
    assert.ok(workflow.indexOf('run: npm ci --no-audit --no-fund') < workflow.indexOf('npm ls remotion @remotion/renderer --depth=0'), path);
    assert.match(workflow, /ensureBrowser\(\)/, path);
    assert.doesNotMatch(workflow, /remotion --version|remotion browser ensure/, path);
  }
});

test('Zach worker enables the optimized software-rendering profile and allows the longer render window', async () => {
  const workflow = await read('../.github/workflows/zach-3d-worker.yml');
  const renderer = await read('../vendor/claude-animation-skills/skills/zach-d-films/engine/render.mjs');
  const engine = await read('../vendor/claude-animation-skills/skills/zach-d-films/engine/src/main.js');
  assert.match(workflow, /ZACH_3D_FAST_RENDER: '1'/);
  assert.ok(workflow.includes("ZACH_3D_ENGINE_V2: ${{ vars.ZACH_3D_ENGINE_V2 || '1' }}"), 'production worker defaults to the supported v2 engine; repository variable can explicitly disable it');
  assert.match(workflow, /ZACH_3D_STANDARD_RENDER: '0'/);
  assert.match(renderer, /ZACH_3D_STANDARD_RENDER === '1' \? false/);
  assert.match(renderer, /v2Render \? '&v2=1'/);
  assert.match(renderer, /ZACH_3D_FAST_RENDER === '1'/);
  assert.match(renderer, /&fast=1/);
  assert.match(engine, /fastRender \? THREE\.PCFShadowMap/);
  assert.match(engine, /samples: fastRender \? 0 : 4/);
  assert.match(engine, /!fastRender && dof\.aperture > 0/);
  assert.match(engine, /renderer\.shadowMap\.enabled = !fastRender/);
  assert.match(engine, /if \(fastRender\) renderer\.render\(shot\.scene, cam\)/);
  assert.match(renderer, /type: fastRender \|\| jpegFrames \? 'jpeg' : 'png'/);
  assert.match(renderer, /const extension = fastRender \|\| jpegFrames \? 'jpg' : 'png'/);
  assert.match(renderer, /const imageCodec = fastRender \|\| jpegFrames \? 'mjpeg' : 'png'/);
});


test('Whiteboard scheduled preflight sees new queued jobs as well as stale in-progress jobs', async () => {
  const workflow = await read('../.github/workflows/whiteboard-render.yml');
  assert.match(workflow, /status=in\.\(queued,narrating,rendering\)/);
});


test('Cartoon worker reads the dedicated literature source columns now present in Supabase', async () => {
  const worker = await read('../local-video-renderer/cartoon-worker.js');
  assert.match(worker, /chapter_text,chapter_reference,source,topic_type/);
  assert.match(worker, /extractChapterSource\(ka\)/);
});

test('Music Studio passes Remotion browser close options to avoid null options destructuring', async () => {
  const worker = await read('../local-video-renderer/music-worker.js');
  assert.match(worker, /browser\.close\(\{\s*silent:\s*true\s*\}\)/);
});
