// Usage:
//   node render.mjs stills 0.5,3,7.2 out_dir      -> PNG stills
//   node render.mjs video out.mp4 [fps] [from] [to] -> frames piped to ffmpeg (no audio)
import { chromium } from 'playwright';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url)); // decodes %20 etc., so paths with spaces work
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.woff2': 'font/woff2', '.m4a': 'audio/mp4' };
const server = http.createServer((req, res) => {
  let p;
  try { p = path.resolve(ROOT, '.' + path.posix.normalize('/' + decodeURIComponent(req.url.split('?')[0]))); } catch { res.writeHead(400); res.end(); return; }
  // only serve files inside the engine folder
  if (p.includes('\0') || (p !== ROOT && !p.startsWith(ROOT + path.sep))) { res.writeHead(403); res.end(); return; }
  fs.readFile(p, (e, d) => { if (e) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': types[path.extname(p)] || 'application/octet-stream' }); res.end(d); });
}).listen(0, '127.0.0.1'); // loopback only: the render server never needs to be reachable from the network
if (!server.listening) await new Promise((ok, fail) => { server.once('listening', ok); server.once('error', fail); });
const port = server.address().port;

// GL=swiftshader forces software WebGL (slow, but works on machines without a usable GPU)
const GL = process.env.GL === 'swiftshader' ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : ['--enable-gpu'];
// On Windows use the installed Chrome, falling back to Playwright's Chromium when it isn't there.
// ANIM_BROWSER=msedge / chrome / bundled picks one (not BROWSER: many Linux shells already set that to e.g. firefox).
const BR = process.env.ANIM_BROWSER || (process.platform === 'win32' ? 'chrome' : 'bundled');
const launch = br => chromium.launch({ ...(br === 'bundled' ? {} : { channel: br }), args: [...GL, '--ignore-gpu-blocklist'] });
const browser = await launch(BR).catch(e => {
  if (process.env.ANIM_BROWSER || BR === 'bundled') throw e;
  console.log(`[render] could not start ${BR}; using Playwright's Chromium`);
  return launch('bundled');
});
let renderWidth = 720, renderHeight = 1280, hasGeneratedPlan = false;
try {
  const plan = JSON.parse(fs.readFileSync(path.join(ROOT, 'generated-plan.json'), 'utf8'));
  const base = plan.resolution === '720p' ? 720 : 1080;
  if (plan.aspectRatio === '16:9') { renderWidth = Math.round(base * 16 / 9); renderHeight = base; }
  else if (plan.aspectRatio === '1:1') { renderWidth = base; renderHeight = base; }
  else { renderWidth = base; renderHeight = Math.round(base * 16 / 9); }
  hasGeneratedPlan = true;
} catch (error) {
  if (error.code !== 'ENOENT') throw new Error('Invalid generated Zach plan: ' + error.message);
}
const page = await browser.newPage({ viewport: { width: renderWidth, height: renderHeight } });
page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') console.log('[page]', m.text()); });
page.on('pageerror', e => console.log('[pageerror]', e.message));
const v2Render = process.env.ZACH_3D_ENGINE_V2 === '1';
const fastRender = process.env.ZACH_3D_STANDARD_RENDER === '1' ? false : process.env.ZACH_3D_FAST_RENDER === '1';
// ZACH_3D_JPEG_FRAMES keeps the full cinematic pipeline (shadows, DOF, bloom)
// but captures frames as JPEG to cut PNG-encode readback cost.
const jpegFrames = !fastRender && process.env.ZACH_3D_JPEG_FRAMES === '1';
await page.goto(`http://127.0.0.1:${port}/index.html?render=1${hasGeneratedPlan ? '&generated=1' : ''}${fastRender ? '&fast=1' : ''}${v2Render ? '&v2=1' : ''}`);
await page.waitForFunction(() => window.renderAt && window.ready);
await page.evaluate(() => window.ready);
const shot = () => page.screenshot({ clip: { x: 0, y: 0, width: renderWidth, height: renderHeight }, type: fastRender || jpegFrames ? 'jpeg' : 'png', ...((fastRender || jpegFrames) ? { quality: 88 } : {}) });

const [mode, a, b, c, d, e] = process.argv.slice(2);
if (mode === 'stills') {
  fs.mkdirSync(b, { recursive: true });
  for (const t of a.split(',').map(Number)) {
    const t0 = Date.now();
    await page.evaluate(t => window.renderAt(t), t);
    const extension = fastRender || jpegFrames ? 'jpg' : 'png';
    fs.writeFileSync(path.join(b, `t_${t.toFixed(2)}.${extension}`), await shot());
    console.log('still', t, Date.now() - t0, 'ms');
  }
} else {
  const fps = Number(b || 30), dur = await page.evaluate(() => window.DURATION);
  const from = Number(c || 0), to = Math.min(Number(d || dur), dur);
  const n0 = Math.round(from * fps), n1 = Math.floor(to * fps);
  const imageCodec = fastRender || jpegFrames ? 'mjpeg' : 'png';
  const ff = spawn('ffmpeg', ['-y', '-v', 'error', '-f', 'image2pipe', '-framerate', String(fps), '-c:v', imageCodec, '-i', '-', '-c:v', 'libx264', '-preset', 'medium', '-crf', '17', '-pix_fmt', 'yuv420p', a], { stdio: ['pipe', 'inherit', 'inherit'] });
  const T0 = Date.now();
  let lastScene = -1;
  const totalScenes = await page.evaluate(() => window.SCENE_COUNT || 1);
  for (let n = n0; n < n1; n++) {
    const sceneIndex = await page.evaluate(t => window.renderAt(t), n / fps);
    if (sceneIndex !== lastScene) {
      lastScene = sceneIndex;
      fs.writeFileSync(path.join(ROOT, '.render-progress.json'), JSON.stringify({ currentScene: sceneIndex + 1, totalScenes }));
      console.log('scene', sceneIndex + 1, '/', totalScenes);
    }
    const buf = await shot();
    if (!ff.stdin.write(buf)) await new Promise(r => ff.stdin.once('drain', r));
    if (n % 30 === 0) console.log(`frame ${n}/${n1} ${((Date.now() - T0) / (n - n0 + 1)).toFixed(0)} ms/frame`);
  }
  ff.stdin.end();
  await new Promise((resolve, reject) => ff.once('close', code => code === 0 ? resolve() : reject(new Error('FFmpeg exited with code ' + code))));
  const substitutions = await page.evaluate(() => window.ZACH_ASSET_SUBSTITUTIONS || []);
  fs.writeFileSync(path.join(ROOT, 'asset-substitutions.json'), JSON.stringify(substitutions, null, 2));
}
await browser.close();
server.close();
