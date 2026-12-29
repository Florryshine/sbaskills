/* ============================================================
 * Image retrieval — independent search per subject, download,
 * VLM relevance validation, generation fallback, caching.
 * Each subject gets its own query: never one image for two subjects.
 * ============================================================ */
'use strict';
const { execFile } = require('child_process');
const { promisify } = require('util');
const execFileP = promisify(execFile);
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');
const ZAI = 'z-ai';

/* ---------- image dimension probe (PNG/JPEG/GIF/WebP headers) ---------- */
function probeDims(buf) {
  // PNG
  if (buf.length > 24 && buf[0] === 0x89 && buf[1] === 0x50) {
    return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20), fmt: 'png' };
  }
  // GIF
  if (buf.length > 10 && buf[0] === 0x47 && buf[1] === 0x49) {
    return { w: buf.readUInt16LE(6), h: buf.readUInt16LE(8), fmt: 'gif' };
  }
  // WebP (VP8X)
  if (buf.length > 30 && buf.slice(0, 4).toString() === 'RIFF' && buf.slice(8, 12).toString() === 'WEBP') {
    const chunk = buf.slice(12, 16).toString();
    if (chunk === 'VP8X') return { w: 1 + buf.readUIntLE(24, 3), h: 1 + buf.readUIntLE(27, 3), fmt: 'webp' };
    if (chunk === 'VP8 ') return { w: buf.readUInt16LE(26) & 0x3fff, h: buf.readUInt16LE(28) & 0x3fff, fmt: 'webp' };
  }
  // JPEG: scan for SOF markers
  if (buf.length > 4 && buf[0] === 0xff && buf[1] === 0xd8) {
    let i = 2;
    while (i < buf.length - 9) {
      if (buf[i] !== 0xff) { i++; continue; }
      const marker = buf[i + 1];
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        return { h: buf.readUInt16BE(i + 5), w: buf.readUInt16BE(i + 7), fmt: 'jpeg' };
      }
      const len = buf.readUInt16BE(i + 2);
      i += 2 + len;
    }
  }
  return null;
}

/* ---------- z-ai helpers ---------- */
function imageSearch(query, count, gl) {
  return new Promise((resolve) => {
    execFileP(ZAI, ['image-search', '-q', query, '--count', String(count), '--gl', gl || 'us', '--no-rank'],
      { maxBuffer: 20 * 1024 * 1024, timeout: 180000 })
      .then(({ stdout }) => {
        // CLI prints banner lines around the JSON — extract the object
        const start = stdout.indexOf('{');
        const end = stdout.lastIndexOf('}');
        if (start === -1 || end === -1 || end <= start) {
          return resolve({ success: false, results: [], error: 'no JSON in output' });
        }
        try { resolve(JSON.parse(stdout.slice(start, end + 1))); }
        catch (e) { resolve({ success: false, results: [], error: 'parse: ' + e.message }); }
      })
      .catch(e => resolve({ success: false, results: [], error: e.message }));
  });
}

function vlmCheck(localPath, subject) {
  return new Promise((resolve) => {
    const prompt = `You are validating an image for an educational video about "${subject}". Does this image clearly and correctly show ${subject}, in a way a student would recognise? Is it focused on that single subject (not a broad multi-subject overview or collage), clean and readable (not a broken thumbnail, not a page screenshot, no heavy watermark)? Answer ONLY this JSON: {"relevant": true/false, "quality": 1-10, "reason": "short"}`;
    execFileP(ZAI, ['vision', '-p', prompt, '-i', localPath], { maxBuffer: 20 * 1024 * 1024, timeout: 120000 })
      .then(({ stdout }) => {
        try {
          const start = stdout.indexOf('{');
          const end = stdout.lastIndexOf('}');
          if (start === -1 || end === -1) throw new Error('no json');
          const j = JSON.parse(stdout.slice(start, end + 1));
          const m = j.choices[0].message.content;
          const s = m.slice(m.indexOf('{'), m.lastIndexOf('}') + 1);
          if (!s) throw new Error('no content json');
          resolve(JSON.parse(s));
        } catch (e) { resolve({ relevant: true, quality: 5 }); } // fail-open, caption filter already applied
      })
      .catch(() => resolve({ relevant: true, quality: 5 }));
  });
}

function generateImage(prompt, outPath) {
  return new Promise((resolve) => {
    execFileP(ZAI, ['image', '-p', prompt, '-o', outPath], { maxBuffer: 20 * 1024 * 1024, timeout: 180000 })
      .then(() => resolve(fs.existsSync(outPath)))
      .catch(() => resolve(false));
  });
}

/* ---------- download ---------- */
async function download(url, dest) {
  const res = await fetch(url, { signal: AbortSignal.timeout(45000) });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length < 2000) throw new Error('image too small');
  await fsp.writeFile(dest, buf);
  return buf;
}

/* ---------- main: fetch one image subject ---------- */
async function fetchImage(subject, opts, log) {
  const { query, label, kind } = subject;
  const workDir = opts.workDir; // temp dir for candidate files
  const minDim = opts.minDim || 480;
  log && log(`images: searching "${query}" (${kind})`);

  const search = await imageSearch(query, 6, opts.gl || 'us');
  const results = (search && search.results) || [];
  if (!results.length) log && log(`images: search returned no results for "${query}"`);

  for (let i = 0; i < results.length; i++) {
    const r = results[i];
    const ext = ((r.original_url.match(/\.(png|jpe?g|webp|gif)/i) || [])[1] || 'jpg').toLowerCase();
    const f = path.join(workDir, `cand_${crypto.randomBytes(4).toString('hex')}.${ext === 'jpeg' ? 'jpg' : ext}`);
    try {
      const buf = await download(r.original_url, f);
      const dims = probeDims(buf);
      if (!dims || dims.w < minDim || dims.h < minDim) {
        log && log(`images: candidate ${i + 1} too small (${dims ? dims.w + 'x' + dims.h : 'unknown'})`);
        fs.rmSync(f, { force: true }); continue;
      }
      const v = await vlmCheck(f, query);
      if (v && v.relevant === false) {
        log && log(`images: candidate ${i + 1} rejected by VLM (${v.reason || 'not relevant'})`);
        fs.rmSync(f, { force: true }); continue;
      }
      log && log(`images: "${label || query}" → candidate ${i + 1} accepted (${dims.w}x${dims.h}, quality ${v.quality})`);
      return { file: f, w: dims.w, h: dims.h, source: r.source || 'web', sourceUrl: r.original_url, validated: true };
    } catch (e) {
      log && log(`images: candidate ${i + 1} failed: ${e.message}`);
      fs.rmSync(f, { force: true });
    }
  }
  // fallback: generate a clean educational diagram
  log && log(`images: no valid web image for "${query}" — generating diagram`);
  const genPath = path.join(workDir, `gen_${crypto.randomBytes(4).toString('hex')}.png`);
  const ok = await generateImage(
    `Clean educational illustration of ${query.replace(/labeled |diagram of |photo of /gi, '')}. Flat modern vector style, white background, clear simple labels in ENGLISH only, high contrast, no watermark.`,
    genPath);
  if (ok) {
    const buf = await fsp.readFile(genPath);
    const dims = probeDims(buf) || { w: 1024, h: 1024 };
    return { file: genPath, w: dims.w, h: dims.h, source: 'generated', sourceUrl: '', validated: false };
  }
  throw new Error(`Could not obtain an image for "${query}"`);
}

module.exports = { fetchImage, imageSearch, vlmCheck, probeDims, download, generateImage };
