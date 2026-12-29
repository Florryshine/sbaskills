/* Smoke test: verifies server, projects, timelines and rendered MP4s.
 * Run with: node scripts/smoke.js  (server must be running on :3000) */
'use strict';
const BASE = process.env.SBA_URL || 'http://127.0.0.1:3000';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
let pass = 0, fail = 0;
function ok(cond, name) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name); }
}

async function j(url, opts) {
  const r = await fetch(BASE + url, opts);
  return { status: r.status, body: await r.json() };
}

(async () => {
  console.log('SBA Stickman Studio — smoke test\n');

  console.log('[1] server health');
  const health = await j('/api/health');
  ok(health.status === 200 && health.body.ok === true, 'GET /api/health → ok');

  console.log('[2] static UI + engine');
  for (const p of ['/', '/export.html', '/engine/gestures.js', '/engine/stickman.js',
    '/engine/compositor.js', '/engine/assets.js', '/studio.js', '/studio.css',
    '/fonts/Poppins-Bold.ttf']) {
    const r = await fetch(BASE + p);
    ok(r.status === 200, `GET ${p} → 200`);
  }

  console.log('[3] engine syntax (node --check)');
  for (const f of ['public/engine/gestures.js', 'public/engine/stickman.js',
    'public/engine/compositor.js', 'public/engine/assets.js', 'public/studio.js',
    'server/index.js', 'server/planner.js', 'server/imagefetch.js',
    'server/narration.js', 'server/render.js', 'server/storage.js']) {
    execFileSync('node', ['--check', path.join(ROOT, f)], { stdio: 'pipe' });
  }
  ok(true, 'all source files parse');

  console.log('[4] projects + timelines');
  const projects = (await j('/api/projects')).body;
  ok(Array.isArray(projects) && projects.length >= 5, `project list has ${projects.length} projects`);
  const modes = new Set(projects.map(p => p.mode));
  ok(modes.has('single') && modes.has('comparison') && modes.has('sequential') && modes.has('classic'),
    'modes present: ' + [...modes].join(', '));

  for (const p of projects) {
    const full = (await j('/api/projects/' + p.id)).body;
    ok(full && full.scenes && full.scenes.length >= 4, `${p.id}: project.json loads (${full.scenes.length} scenes)`);
    const tl = (await j('/api/projects/' + p.id + '/timeline')).body;
    ok(tl && tl.scenes && tl.duration > 5, `${p.id}: timeline ok (${tl.duration.toFixed(1)}s, ${tl.W}x${tl.H})`);
    // comparison projects must have >= 2 independent image subjects
    if (p.mode === 'comparison') {
      ok(full.images.length >= 2 &&
        full.images[0].query !== full.images[1].query,
        `${p.id}: comparison has 2 independent image subjects`);
      const sA = full.scenes.find(s => s.highlight === 'a');
      const sB = full.scenes.find(s => s.highlight === 'b');
      ok(!!sA && !!sB && sA.imageIndex !== sB.imageIndex,
        `${p.id}: scene A vs B point at different images`);
    }
    // sequential projects must switch images across scenes
    if (p.mode === 'sequential') {
      const idxs = full.scenes.map(s => s.imageIndex);
      ok(new Set(idxs).size >= 2, `${p.id}: sequential uses ${new Set(idxs).size} distinct images`);
    }
  }

  console.log('[5] rendered MP4s');
  let rendered = 0;
  for (const p of projects) {
    const mp4 = path.join(ROOT, 'projects', p.id, 'render', 'final.mp4');
    if (!fs.existsSync(mp4)) continue; // not rendered in this clone yet
    rendered++;
    const out = execFileSync('ffprobe', ['-v', 'error', '-show_entries',
      'format=duration', '-show_entries', 'stream=codec_name', '-of', 'csv=p=0', mp4]).toString();
    ok(/h264/.test(out), `${p.id}: h264 stream`);
    ok(/aac/.test(out), `${p.id}: aac audio track`);
    const durLine = out.trim().split('\n').find(l => /^[\d.]+$/.test(l.trim()));
    const dur = durLine ? parseFloat(durLine) : 0;
    ok(dur > 10, `${p.id}: duration ${dur.toFixed(1)}s`);
  }
  if (!rendered) {
    console.log('  ⊘ no renders yet — renders are not kept in git; render via the Studio UI or POST /api/projects/:id/render');
  }

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('SMOKE ERROR:', e.message); process.exit(1); });
