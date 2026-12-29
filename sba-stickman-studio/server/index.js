/* ============================================================
 * SBA Stickman Studio — server & API
 * Modes: classic (presenter-only explainer) + image-presenter
 * (single / comparison / sequential / labels).
 * Pipeline: plan → images → tts → timeline → (edit) → render.
 * ============================================================ */
'use strict';
const express = require('express');
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const storage = require('./storage');
const planner = require('./planner');
const imagefetch = require('./imagefetch');
const narration = require('./narration');
const { renderProject } = require('./render');

const app = express();
app.use(express.json({ limit: '25mb' }));

/* ---------- static ---------- */
const PUB = path.join(__dirname, '..', 'public');
app.use(express.static(PUB));
app.use('/fonts', express.static(path.join(PUB, 'fonts')));
app.use('/engine', express.static(path.join(PUB, 'engine')));

/* ---------- jobs ---------- */
const jobs = new Map();
function newJob(kind) {
  const id = crypto.randomBytes(6).toString('hex');
  const job = { id, kind, status: 'running', log: [], started: Date.now() };
  jobs.set(id, job);
  return job;
}
function jobLog(job, msg) {
  const line = `[${new Date().toISOString().slice(11, 19)}] ${msg}`;
  job.log.push(line);
  console.log(`[${job.kind}] ${msg}`);
}

app.get('/api/jobs/:id', (req, res) => {
  const j = jobs.get(req.params.id);
  if (!j) return res.status(404).json({ error: 'job not found' });
  res.json({ id: j.id, status: j.status, log: j.log, error: j.error || null, projectId: j.projectId || null });
});

/* ---------- generation pipeline (serialized to respect API rate limits) ---------- */
let genQueue = Promise.resolve();
app.post('/api/generate', async (req, res) => {
  const opts = req.body || {};
  if (!opts.topic && !opts.script) return res.status(400).json({ error: 'topic or script required' });
  const job = newJob('generate');
  res.json({ jobId: job.id });

  genQueue = genQueue.then(() => (async () => {
    try {
      const topic = (opts.topic || opts.script.slice(0, 60)).trim();
      // 1. plan
      jobLog(job, 'planning scenes…');
      const plan = await planner.plan(opts, m => jobLog(job, m));
      jobLog(job, `plan: mode=${plan.mode}, ${plan.scenes.length} scenes, images=${plan.images.length}`);

      // 2. project shell
      const id = storage.newId(topic);
      storage.ensureDirs(id);
      const dir = storage.projectDir(id);
      const project = {
        id, title: plan.title, mode: plan.mode, summary: plan.summary,
        format: ['9:16', '16:9', '1:1'].includes(opts.format) ? opts.format : '9:16',
        presenter: ['professor', 'doc', 'coach', 'scout'].includes(opts.presenter) ? opts.presenter : 'professor',
        theme: ['slate', 'indigo', 'teal'].includes(opts.theme) ? opts.theme : 'slate',
        voice: opts.voice || 'tongtong',
        speed: Math.min(2, Math.max(0.5, opts.speed || 1.0)),
        topic: opts.topic || '',
        createdAt: new Date().toISOString(),
        images: [], scenes: plan.scenes
      };

      // 3. images — one independent fetch per subject
      const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sba-img-'));
      try {
        if (plan.images.length) {
          jobLog(job, `fetching ${plan.images.length} image subject(s), each with its own query…`);
          for (const im of plan.images) {
            const got = await imagefetch.fetchImage(im, { workDir: tmp }, m => jobLog(job, m));
            const ext = path.extname(got.file) || '.jpg';
            const name = `img${im.id}${ext}`;
            await fsp.copyFile(got.file, storage.assetPath(id, name));
            fs.rmSync(got.file, { force: true });
            project.images.push({
              id: im.id, label: im.label, query: im.query, kind: im.kind,
              path: `/api/projects/${id}/assets/${name}`,
              w: got.w, h: got.h, source: got.source, sourceUrl: got.sourceUrl,
              validated: got.validated, alternatives: []
            });
          }
        } else {
          jobLog(job, 'labels/classic mode — no images needed');
        }
      } finally {
        fs.rmSync(tmp, { force: true, recursive: true });
      }

      // 4. TTS
      jobLog(job, 'synthesizing narration…');
      await narration.synthesizeScenes(project, path.join(dir, 'assets'), m => jobLog(job, m));

      // 5. timeline
      jobLog(job, 'building timeline…');
      const timeline = await narration.buildTimeline(project, m => jobLog(job, m));
      await fsp.writeFile(path.join(dir, 'timeline.json'), JSON.stringify(timeline, null, 2));
      jobLog(job, `timeline: ${(timeline.duration).toFixed(1)}s, ${timeline.W}x${timeline.H}`);

      // 6. save
      await storage.saveProject(project);
      jobLog(job, `project saved: ${id}`);
      job.status = 'done';
      job.projectId = id;
    } catch (e) {
      job.status = 'error';
      job.error = e.message;
      jobLog(job, 'ERROR: ' + e.message);
    }
  })()).catch(() => { });
});

/* ---------- projects ---------- */
app.get('/api/projects', async (req, res) => {
  res.json(await storage.listProjects());
});

app.get('/api/projects/:id', async (req, res) => {
  try { res.json(await storage.loadProject(req.params.id)); }
  catch (e) { res.status(404).json({ error: 'not found' }); }
});

app.put('/api/projects/:id', async (req, res) => {
  try {
    const p = req.body;
    if (!p || p.id !== req.params.id) return res.status(400).json({ error: 'id mismatch' });
    // re-validate light
    if (!Array.isArray(p.scenes) || !Array.isArray(p.images)) return res.status(400).json({ error: 'bad project shape' });
    await storage.saveProject(p);
    res.json({ ok: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/projects/:id/timeline', async (req, res) => {
  try {
    const f = path.join(storage.projectDir(req.params.id), 'timeline.json');
    res.sendFile(f);
  } catch (e) { res.status(404).json({ error: 'no timeline' }); }
});

app.get('/api/projects/:id/assets/:name', (req, res) => {
  const f = storage.assetPath(req.params.id, req.params.name);
  if (!fs.existsSync(f)) return res.status(404).end();
  res.setHeader('Cache-Control', 'public, max-age=31536000');
  res.sendFile(f);
});

app.get('/api/projects/:id/audio/:name', (req, res) => {
  const f = path.join(storage.projectDir(req.params.id), 'assets', path.basename(req.params.name));
  if (!fs.existsSync(f)) return res.status(404).end();
  res.sendFile(f);
});

/* ---------- rebuild timeline (after edits) ---------- */
app.post('/api/projects/:id/rebuild', async (req, res) => {
  const job = newJob('rebuild');
  res.json({ jobId: job.id });
  (async () => {
    try {
      const project = await storage.loadProject(req.params.id);
      const dir = storage.projectDir(project.id);
      const body = req.body || {};
      const retts = body.retts !== false; // default true

      if (retts) {
        // re-synthesize scenes whose narration changed
        for (const s of project.scenes) {
          const f = path.join(dir, 'assets', s.id + '.wav');
          const need = !fs.existsSync(f) || (s._narrationDirty);
          if (need) {
            jobLog(job, `tts: re-synthesizing ${s.id}`);
            await narration.tts(s.narration, f, project.voice, project.speed);
          }
          s.audioFile = f;
          s._narrationDirty = false;
        }
      } else {
        for (const s of project.scenes) {
          s.audioFile = path.join(dir, 'assets', s.id + '.wav');
        }
      }
      const timeline = await narration.buildTimeline(project, m => jobLog(job, m));
      await fsp.writeFile(path.join(dir, 'timeline.json'), JSON.stringify(timeline, null, 2));
      await storage.saveProject(project);
      jobLog(job, `timeline rebuilt: ${timeline.duration.toFixed(1)}s`);
      job.status = 'done';
      job.projectId = project.id;
    } catch (e) {
      job.status = 'error'; job.error = e.message; jobLog(job, 'ERROR: ' + e.message);
    }
  })();
});

/* ---------- image replacement ---------- */
app.post('/api/projects/:id/images/:slot/refetch', async (req, res) => {
  const job = newJob('refetch');
  res.json({ jobId: job.id });
  (async () => {
    try {
      const project = await storage.loadProject(req.params.id);
      const slot = parseInt(req.params.slot, 10);
      const im = project.images[slot];
      if (!im) throw new Error('bad slot');
      const query = (req.body && req.body.query) || im.query;
      im.query = query;
      jobLog(job, `re-fetching image ${slot}: "${query}"`);
      const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sba-img-'));
      try {
        const got = await imagefetch.fetchImage({ query, label: im.label, kind: im.kind }, { workDir: tmp }, m => jobLog(job, m));
        const ext = path.extname(got.file) || '.jpg';
        const name = `img${im.id}_${crypto.randomBytes(3).toString('hex')}${ext}`;
        await fsp.copyFile(got.file, storage.assetPath(project.id, name));
        fs.rmSync(got.file, { force: true });
        im.path = `/api/projects/${project.id}/assets/${name}`;
        im.w = got.w; im.h = got.h; im.source = got.source; im.sourceUrl = got.sourceUrl;
        im.validated = got.validated;
      } finally { fs.rmSync(tmp, { force: true, recursive: true }); }
      await storage.saveProject(project);
      jobLog(job, 'image replaced');
      job.status = 'done'; job.projectId = project.id;
    } catch (e) {
      job.status = 'error'; job.error = e.message; jobLog(job, 'ERROR: ' + e.message);
    }
  })();
});

app.post('/api/projects/:id/images/:slot/custom', async (req, res) => {
  try {
    const project = await storage.loadProject(req.params.id);
    const slot = parseInt(req.params.slot, 10);
    const im = project.images[slot];
    if (!im) return res.status(400).json({ error: 'bad slot' });
    const { url } = req.body || {};
    if (!url) return res.status(400).json({ error: 'url required' });
    const tmp = path.join(os.tmpdir(), 'sba-custom-' + crypto.randomBytes(4).toString('hex'));
    const buf = await imagefetch.download(url, tmp);
    const dims = imagefetch.probeDims(buf);
    if (!dims) { fs.rmSync(tmp, { force: true }); return res.status(400).json({ error: 'not a valid image' }); }
    const name = `img${im.id}_${crypto.randomBytes(3).toString('hex')}${path.extname(tmp) || '.jpg'}`;
    await fsp.copyFile(tmp, storage.assetPath(project.id, name));
    fs.rmSync(tmp, { force: true });
    im.path = `/api/projects/${project.id}/assets/${name}`;
    im.w = dims.w; im.h = dims.h; im.source = 'custom'; im.validated = false;
    await storage.saveProject(project);
    res.json({ ok: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

/* ---------- render ---------- */
app.post('/api/projects/:id/render', async (req, res) => {
  let project;
  try { project = await storage.loadProject(req.params.id); }
  catch (e) { return res.status(404).json({ error: 'not found' }); }
  const job = newJob('render');
  res.json({ jobId: job.id });
  (async () => {
    try {
      const tlFile = path.join(storage.projectDir(project.id), 'timeline.json');
      if (!fs.existsSync(tlFile)) throw new Error('no timeline — run rebuild first');
      const timeline = JSON.parse(await fsp.readFile(tlFile, 'utf8'));
      await renderProject(project, timeline, m => jobLog(job, m));
      job.status = 'done'; job.projectId = project.id;
    } catch (e) {
      job.status = 'error'; job.error = e.message; jobLog(job, 'ERROR: ' + e.message);
    }
  })();
});

app.get('/api/projects/:id/video', (req, res) => {
  const f = storage.renderPath(req.params.id, 'final.mp4');
  if (!fs.existsSync(f)) return res.status(404).json({ error: 'not rendered yet' });
  res.setHeader('Content-Type', 'video/mp4');
  res.setHeader('Cache-Control', 'no-cache');
  res.sendFile(f);
});

app.get('/api/health', (req, res) => res.json({ ok: true, name: 'SBA Stickman Studio' }));

/* ---------- boot ---------- */
const PORT = parseInt(process.env.PORT || '3000', 10);
const server = app.listen(PORT, '127.0.0.1', () => {
  global.SBA_PORT = PORT;
  console.log(`SBA Stickman Studio → http://127.0.0.1:${PORT}`);
});
module.exports = app;
