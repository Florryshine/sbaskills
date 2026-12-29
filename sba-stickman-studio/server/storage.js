/* ============================================================
 * Storage — project persistence under projects/
 * {id}/project.json, {id}/assets/*, {id}/render/*
 * ============================================================ */
'use strict';
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');

const ROOT = path.join(__dirname, '..', 'projects');

function ensureDirs(id) {
  const base = path.join(ROOT, id);
  for (const d of [base, path.join(base, 'assets'), path.join(base, 'render')]) {
    fs.mkdirSync(d, { recursive: true });
  }
  return base;
}

function slugify(s) {
  return String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'project';
}

function newId(topic) {
  const d = new Date();
  const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}-${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}${String(d.getSeconds()).padStart(2, '0')}`;
  return `${slugify(topic)}-${stamp}`;
}

async function saveProject(project) {
  ensureDirs(project.id);
  const f = path.join(ROOT, project.id, 'project.json');
  await fsp.writeFile(f, JSON.stringify(project, null, 2));
  return f;
}

async function loadProject(id) {
  const f = path.join(ROOT, id, 'project.json');
  const txt = await fsp.readFile(f, 'utf8');
  return JSON.parse(txt);
}

async function listProjects() {
  if (!fs.existsSync(ROOT)) return [];
  const out = [];
  for (const name of fs.readdirSync(ROOT)) {
    const f = path.join(ROOT, name, 'project.json');
    try {
      const p = JSON.parse(await fsp.readFile(f, 'utf8'));
      out.push({
        id: p.id, title: p.title, mode: p.mode, format: p.format, presenter: p.presenter,
        createdAt: p.createdAt, hasRender: fs.existsSync(path.join(ROOT, name, 'render', 'final.mp4'))
      });
    } catch (e) { /* skip broken */ }
  }
  out.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  return out;
}

function projectDir(id) { return path.join(ROOT, id); }
function assetPath(id, name) { return path.join(ROOT, id, 'assets', path.basename(name)); }
function renderPath(id, name) { return path.join(ROOT, id, 'render', path.basename(name)); }

module.exports = { saveProject, loadProject, listProjects, ensureDirs, projectDir, assetPath, renderPath, ROOT, newId, slugify };
