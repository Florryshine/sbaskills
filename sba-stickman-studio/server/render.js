/* ============================================================
 * Renderer — deterministic headless frame export via Playwright
 * + ffmpeg assembly (frames + master audio → MP4).
 * Same engine code as the browser preview → preview == export.
 * ============================================================ */
'use strict';
const { execFile } = require('child_process');
const { promisify } = require('util');
const execFileP = promisify(execFile);
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { chromium } = require('playwright');
const storage = require('./storage');
const narration = require('./narration');

async function renderProject(project, timeline, log) {
  const dir = storage.projectDir(project.id);
  const renderDir = path.join(dir, 'render');
  fs.mkdirSync(renderDir, { recursive: true });
  const framesDir = path.join(renderDir, 'frames');
  fs.rmSync(framesDir, { force: true, recursive: true });
  fs.mkdirSync(framesDir, { recursive: true });

  const master = path.join(renderDir, 'master.wav');
  const narration = require('./narration');
  await narration.assembleAudio(timeline, master);

  const totalFrames = Math.ceil(timeline.duration * timeline.fps);
  const fps = timeline.fps;
  log && log(`render: ${totalFrames} frames @ ${fps}fps (${timeline.duration.toFixed(1)}s, ${timeline.W}x${timeline.H})`);

  const browser = await chromium.launch({ args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  try {
    const page = await browser.newPage({ viewport: { width: Math.min(timeline.W, 1280), height: Math.min(timeline.H, 800) } });
    await page.goto('http://127.0.0.1:' + (global.SBA_PORT || 3000) + '/export.html', { waitUntil: 'networkidle' });
    await page.waitForFunction('window.__ready === true');
    const imageUrls = (project.images || []).map(im => im && im.path ? im.path : null);
    const init = await page.evaluate(({ p, tl, urls }) => window.__init(p, tl, urls), { p: project, tl: timeline, urls: imageUrls });
    log && log(`render: export harness ready (${init.w}x${init.h}, ${init.images} image(s) loaded)`);

    const BATCH = 24;
    let done = 0;
    for (let start = 0; start < totalFrames; start += BATCH) {
      const idxs = [];
      for (let i = start; i < Math.min(start + BATCH, totalFrames); i++) idxs.push(i);
      const dataUrls = await page.evaluate(({ ix, f }) => window.__renderFrames(ix, f, 0.92), { ix: idxs, f: fps });
      for (let k = 0; k < dataUrls.length; k++) {
        const b64 = dataUrls[k].split(',')[1];
        await fsp.writeFile(path.join(framesDir, 'f' + String(idxs[k]).padStart(6, '0') + '.jpg'), Buffer.from(b64, 'base64'));
      }
      done += dataUrls.length;
      if (done % 300 < BATCH) log && log(`render: ${done}/${totalFrames} frames`);
    }
  } finally {
    await browser.close();
  }

  // assemble video
  const out = path.join(renderDir, 'final.mp4');
  const ffArgs = [
    '-y',
    '-framerate', String(fps),
    '-i', path.join(framesDir, 'f%06d.jpg')
  ];
  if (fs.existsSync(master)) {
    ffArgs.push('-i', master);
  }
  ffArgs.push(
    '-c:v', 'libx264', '-preset', 'medium', '-crf', '19',
    '-pix_fmt', 'yuv420p', '-movflags', '+faststart',
    '-vf', `scale=${timeline.W}:${timeline.H}:flags=lanczos`
  );
  if (fs.existsSync(master)) {
    ffArgs.push('-c:a', 'aac', '-b:a', '160k', '-shortest');
  }
  ffArgs.push(out);
  await execFileP('ffmpeg', ffArgs, { maxBuffer: 20 * 1024 * 1024, timeout: 900000 });

  // cleanup frames
  fs.rmSync(framesDir, { force: true, recursive: true });
  log && log(`render: done → ${out}`);
  return out;
}

module.exports = { renderProject };
