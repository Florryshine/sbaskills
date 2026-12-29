/* ============================================================
 * Setup — restore the runtime assets that are not kept in git.
 *
 *   1. Fonts     public/fonts/Poppins-*.ttf  (SIL OFL; fetched from
 *                the google/fonts repository)
 *   2. Images    each sample project's assets (re-downloaded from the
 *                sourceUrl recorded in its project.json)
 *   3. Audio     each sample project's scene WAVs (only with --audio;
 *                needs the z-ai CLI — the same TTS the server uses)
 *   4. Fixups    the audio paths recorded in project.json /
 *                timeline.json are rewritten to point at THIS clone.
 *
 * Idempotent — existing non-empty files are skipped (--force
 * re-downloads everything).
 *
 * Usage: node scripts/setup-assets.js [--audio] [--force]
 * ============================================================ */
'use strict';
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');

const ROOT = path.join(__dirname, '..');
const PROJ = path.join(ROOT, 'projects');
const FORCE = process.argv.includes('--force');
const WANT_AUDIO = process.argv.includes('--audio');

const FONT_BASE = 'https://raw.githubusercontent.com/google/fonts/main/ofl/poppins/';
const FONTS = ['Poppins-Bold.ttf', 'Poppins-SemiBold.ttf', 'Poppins-ExtraBold.ttf'];

async function get(url) {
  const r = await fetch(url, { redirect: 'follow' });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return Buffer.from(await r.arrayBuffer());
}

async function ensure(url, dest, what) {
  try {
    if (!FORCE && fs.existsSync(dest) && fs.statSync(dest).size > 0) {
      console.log(`  ⊙ ${what}: already present`);
      return true;
    }
    const buf = await get(url);
    await fsp.mkdir(path.dirname(dest), { recursive: true });
    await fsp.writeFile(dest, buf);
    console.log(`  ✓ ${what}: ${path.relative(ROOT, dest)} (${(buf.length / 1024).toFixed(0)} KB)`);
    return true;
  } catch (e) {
    console.error(`  ✗ ${what}: ${e.message}  [${url}]`);
    return false;
  }
}

(async () => {
  console.log('SBA Stickman Studio — asset setup\n');

  /* ---------- 1. fonts ---------- */
  console.log('[fonts] Poppins (SIL Open Font License)');
  let hardFail = false;
  for (const f of FONTS) {
    if (!await ensure(FONT_BASE + f, path.join(ROOT, 'public', 'fonts', f), f)) hardFail = true;
  }
  if (hardFail) console.error('  ! missing fonts — rendering falls back to system fonts');

  /* ---------- 2. sample projects ---------- */
  const ids = fs.readdirSync(PROJ, { withFileTypes: true })
    .filter(d => d.isDirectory())
    .map(d => d.name)
    .filter(id => fs.existsSync(path.join(PROJ, id, 'project.json')));

  let images = 0, imagesFailed = 0, audioDone = 0, audioKept = 0;

  for (const id of ids) {
    const dir = path.join(PROJ, id);
    const pj = JSON.parse(await fsp.readFile(path.join(dir, 'project.json'), 'utf8'));
    console.log(`\n[${id}] ${pj.mode} · ${pj.title}`);

    // images from their recorded source URLs
    for (const im of pj.images || []) {
      const name = path.basename(im.path || '');
      if (!name || !im.sourceUrl) continue;
      images++;
      if (!await ensure(im.sourceUrl, path.join(dir, 'assets', name), `image: ${im.label || name}`)) imagesFailed++;
    }

    /* ---------- 3. audio (opt-in; needs z-ai CLI) ---------- */
    if (WANT_AUDIO) {
      const { tts } = require('../server/narration');
      for (const s of pj.scenes || []) {
        const f = path.join(dir, 'assets', s.id + '.wav');
        if (!FORCE && fs.existsSync(f) && fs.statSync(f).size > 0) { audioKept++; continue; }
        try {
          await tts(s.narration, f, pj.voice, pj.speed || 1.0);
          audioDone++;
          console.log(`  ✓ tts ${s.id}: "${s.narration.slice(0, 50)}${s.narration.length > 50 ? '…' : ''}"`);
        } catch (e) {
          console.error(`  ✗ tts ${s.id}: ${e.message}`);
        }
        await new Promise(r => setTimeout(r, 1500)); // pace calls to stay under rate limits
      }
    }

    /* ---------- 4. relocalize audio paths ---------- */
    // project.json: scenes[].audioFile was recorded as an absolute path on the
    // machine that generated the project — repoint it at THIS clone.
    let dirty = false;
    for (const s of pj.scenes || []) {
      if (s.audioFile) {
        const local = path.join(dir, 'assets', path.basename(s.audioFile));
        if (local !== s.audioFile) { s.audioFile = local; dirty = true; }
      }
    }
    if (dirty) await fsp.writeFile(path.join(dir, 'project.json'), JSON.stringify(pj, null, 2) + '\n');

    const tlPath = path.join(dir, 'timeline.json');
    if (fs.existsSync(tlPath)) {
      const tl = JSON.parse(await fsp.readFile(tlPath, 'utf8'));
      let tdirty = false;
      const fix = p => {
        const local = path.join(dir, 'assets', path.basename(p));
        if (local !== p) { tdirty = true; }
        return local;
      };
      for (const s of tl.scenes || []) if (s.audioFile) s.audioFile = fix(s.audioFile);
      for (const a of tl.audioFiles || []) if (a.file) a.file = fix(a.file);
      if (tdirty) await fsp.writeFile(tlPath, JSON.stringify(tl, null, 2) + '\n');
    }
  }

  /* ---------- summary ---------- */
  console.log(`\ndone: ${FONTS.length} fonts · ${images} sample images` +
    (WANT_AUDIO ? ` · ${audioDone + audioKept} narration wavs (${audioDone} synthesized)` : '') +
    ` · audio paths localized for ${ids.length} project(s)`);
  if (imagesFailed) {
    console.error(`${imagesFailed} sample image(s) could not be downloaded — ` +
      'their URLs may have expired. The affected project(s) still work; replace the image via the Studio UI.');
  }
  if (!WANT_AUDIO) {
    console.log('note: sample narration audio is not restored — run with --audio (requires the z-ai CLI)');
  }
  process.exit(hardFail || imagesFailed ? 1 : 0);
})().catch(e => { console.error('SETUP ERROR:', e); process.exit(1); });
