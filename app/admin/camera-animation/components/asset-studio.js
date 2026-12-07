'use client';

import { useEffect, useMemo, useState } from 'react';

const DB_NAME = 'sba-camera-animation-assets';
const STORE = 'models';
const MAX_FILE_BYTES = 80 * 1024 * 1024;

function openAssetDb() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'id' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function withStore(mode, action) {
  const db = await openAssetDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const store = tx.objectStore(STORE);
    const request = action(store);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    tx.oncomplete = () => db.close();
    tx.onerror = () => { db.close(); reject(tx.error); };
  });
}

function inspectGlb(buffer) {
  const view = new DataView(buffer);
  if (buffer.byteLength < 20 || view.getUint32(0, true) !== 0x46546c67) {
    throw new Error('This file is not a valid binary GLB. Download the .glb version of the model.');
  }
  const version = view.getUint32(4, true);
  const declaredLength = view.getUint32(8, true);
  if (version !== 2 || declaredLength > buffer.byteLength || declaredLength < 20) {
    throw new Error('Unsupported or incomplete GLB file. Expected glTF Binary version 2.');
  }
  const chunkLength = view.getUint32(12, true);
  const chunkType = view.getUint32(16, true);
  if (chunkType !== 0x4e4f534a || 20 + chunkLength > buffer.byteLength) {
    throw new Error('The GLB JSON metadata chunk is invalid.');
  }
  const jsonText = new TextDecoder().decode(new Uint8Array(buffer, 20, chunkLength)).replace(/\0+$/g, '').trim();
  const gltf = JSON.parse(jsonText);
  const nodes = gltf.nodes || [];
  const skins = gltf.skins || [];
  const animations = gltf.animations || [];
  const meshes = gltf.meshes || [];
  const materials = gltf.materials || [];
  const joints = skins.reduce((sum, skin) => sum + (skin.joints?.length || 0), 0);
  return {
    gltfVersion: gltf.asset?.version || 'unknown',
    generator: gltf.asset?.generator || 'Not specified',
    nodes: nodes.length,
    meshes: meshes.length,
    materials: materials.length,
    skins: skins.length,
    joints,
    animations: animations.map((item) => item.name || 'Unnamed animation'),
    hasRig: skins.length > 0 && joints > 0,
    hasAnimations: animations.length > 0,
    bounds: gltf.scene ?? 0,
  };
}

export default function AssetStudio() {
  const [assets, setAssets] = useState([]);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('Your imported models are saved in this browser, not uploaded to a paid service.');
  const [editingId, setEditingId] = useState('');
  const [draft, setDraft] = useState(null);
  const [search, setSearch] = useState('');
  const [providerQuery, setProviderQuery] = useState('');
  const [providerResults, setProviderResults] = useState([]);
  const [providerBusy, setProviderBusy] = useState(false);

  const refresh = async () => {
    try {
      const records = await withStore('readonly', (store) => store.getAll());
      setAssets((records || []).sort((a, b) => b.createdAt - a.createdAt));
    } catch (error) {
      setStatus(error.message || 'Could not open the local model library.');
    }
  };

  useEffect(() => { refresh(); }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return q ? assets.filter((asset) => [asset.name, asset.category, asset.tags, asset.source].join(' ').toLowerCase().includes(q)) : assets;
  }, [assets, search]);

  const searchPolyHaven = async () => {
    if (providerQuery.trim().length < 2) {
      setStatus('Enter at least two letters to search Poly Haven.');
      return;
    }
    setProviderBusy(true);
    try {
      const response = await fetch(`/api/admin/camera-animation/assets/search?q=${encodeURIComponent(providerQuery)}`);
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Model search failed.');
      setProviderResults(result.results || []);
      setStatus(`Found ${result.results?.length || 0} matching Poly Haven model(s). These assets are CC0.`);
    } catch (error) {
      setStatus(error.message || 'Could not search Poly Haven.');
    } finally {
      setProviderBusy(false);
    }
  };

  const importFile = async (file) => {
    if (!file) return;
    if (file.size > MAX_FILE_BYTES) {
      setStatus('Model is larger than 80 MB. Optimise it or import a smaller GLB.');
      return;
    }
    if (!file.name.toLowerCase().endsWith('.glb')) {
      setStatus('For this first importer, use a single-file .glb. A .gltf often depends on separate texture and binary files.');
      return;
    }
    setBusy(true);
    setStatus('Inspecting the model and preparing its asset record…');
    try {
      const buffer = await file.arrayBuffer();
      const inspection = inspectGlb(buffer);
      const id = globalThis.crypto?.randomUUID?.() || `asset-${Date.now()}-${Math.random().toString(36).slice(2)}`;
      const record = {
        id,
        name: file.name.replace(/\.glb$/i, ''),
        fileName: file.name,
        size: file.size,
        category: inspection.hasRig ? 'character' : 'prop-or-environment',
        source: 'User import',
        license: 'Not recorded — verify before commercial use',
        attribution: '',
        tags: '',
        style: 'Original',
        customizationNotes: '',
        inspection,
        buffer,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      await withStore('readwrite', (store) => store.put(record));
      await refresh();
      setStatus(`Imported ${file.name}. ${inspection.hasRig ? 'A skeleton rig was detected.' : 'No skeleton rig was detected; this may be a prop, environment or unrigged model.'} ${inspection.hasAnimations ? `${inspection.animations.length} animation clip(s) found.` : 'No embedded animation clips found.'}`);
    } catch (error) {
      setStatus(error.message || 'Could not import this model.');
    } finally {
      setBusy(false);
    }
  };

  const beginEdit = (asset) => {
    setEditingId(asset.id);
    setDraft({
      name: asset.name,
      category: asset.category,
      source: asset.source,
      license: asset.license,
      attribution: asset.attribution || '',
      tags: asset.tags || '',
      style: asset.style || 'Original',
      customizationNotes: asset.customizationNotes || '',
    });
  };

  const saveEdit = async () => {
    if (!draft || !editingId) return;
    const asset = assets.find((item) => item.id === editingId);
    if (!asset) return;
    await withStore('readwrite', (store) => store.put({ ...asset, ...draft, updatedAt: Date.now() }));
    setEditingId('');
    setDraft(null);
    await refresh();
    setStatus('Asset profile updated. Original model bytes remain unchanged.');
  };

  const download = (asset) => {
    const blob = new Blob([asset.buffer], { type: 'model/gltf-binary' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = asset.fileName || `${asset.name}.glb`;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  };

  const remove = async (asset) => {
    if (!window.confirm(`Remove ${asset.name} from this browser's local asset library?`)) return;
    await withStore('readwrite', (store) => store.delete(asset.id));
    await refresh();
    setStatus(`${asset.name} removed from this browser.`);
  };

  const exportManifest = () => {
    const manifest = assets.map(({ buffer, ...metadata }) => metadata);
    const blob = new Blob([JSON.stringify({ schema: 'sba-3d-assets-v1', assets: manifest }, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'sba-3d-asset-manifest.json';
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  };

  return (
    <section className="rounded-2xl border border-violet-200 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-black uppercase tracking-wider text-violet-700">Phase 5 · 3D Asset Studio</p>
          <h2 className="mt-1 text-xl font-black text-slate-900">Import, inspect and prepare reusable 3D models</h2>
          <p className="mt-1 max-w-3xl text-sm leading-6 text-slate-600">Bring in real GLB models from model libraries or your own files. SBA inspects their structure, records licensing and lets you prepare a reusable asset profile.</p>
        </div>
        <span className="rounded-full border border-violet-200 bg-violet-50 px-3 py-1.5 text-xs font-bold text-violet-800">LOCAL · NO PAID API</span>
      </div>

      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <a href="https://poly.pizza/" target="_blank" rel="noreferrer" className="rounded-xl border border-slate-200 p-3 hover:border-violet-400"><strong className="block text-sm">Poly Pizza</strong><span className="text-xs text-slate-500">Stylised models · check each licence</span></a>
        <a href="https://polyhaven.com/models" target="_blank" rel="noreferrer" className="rounded-xl border border-slate-200 p-3 hover:border-violet-400"><strong className="block text-sm">Poly Haven</strong><span className="text-xs text-slate-500">CC0 models, textures and HDRIs</span></a>
        <a href="https://sketchfab.com/features/free-3d-models" target="_blank" rel="noreferrer" className="rounded-xl border border-slate-200 p-3 hover:border-violet-400"><strong className="block text-sm">Sketchfab</strong><span className="text-xs text-slate-500">Large catalogue · per-model licence</span></a>
        <a href="https://kenney.nl/assets" target="_blank" rel="noreferrer" className="rounded-xl border border-slate-200 p-3 hover:border-violet-400"><strong className="block text-sm">Kenney</strong><span className="text-xs text-slate-500">Free game asset packs</span></a>
      </div>

      <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50/40 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div><h3 className="font-black text-slate-900">Search real models inside SBA</h3><p className="text-xs text-slate-600">Search Poly Haven's live catalogue. Its models are CC0; download a suitable model from its page, then import the GLB below.</p></div>
          <span className="text-[10px] font-black uppercase text-emerald-800">Powered by Poly Haven</span>
        </div>
        <div className="mt-3 flex flex-col gap-2 sm:flex-row">
          <input value={providerQuery} onChange={(event) => setProviderQuery(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') searchPolyHaven(); }} placeholder="Search: chair, tree, house, vehicle…" className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm" />
          <button onClick={searchPolyHaven} disabled={providerBusy || providerQuery.trim().length < 2} className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-bold text-white disabled:opacity-50">{providerBusy ? 'Searching…' : 'Search models'}</button>
        </div>
        {providerResults.length > 0 ? <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {providerResults.map((item) => <a key={item.id} href={item.url} target="_blank" rel="noreferrer" className="flex gap-3 rounded-lg border border-slate-200 bg-white p-2 hover:border-emerald-500">
            {item.thumbnail ? <img src={item.thumbnail} alt="" className="h-16 w-16 rounded-md bg-slate-100 object-cover" /> : <div className="h-16 w-16 rounded-md bg-slate-100" />}
            <span className="min-w-0"><strong className="block text-xs text-slate-900">{item.name}</strong><span className="mt-1 block text-[10px] text-slate-500">{item.category || '3D model'} · CC0</span><span className="mt-1 block text-[10px] font-bold text-emerald-700">Open model page ↗</span></span>
          </a>)}
        </div> : null}
      </div>

      <div className="mt-4 rounded-xl border-2 border-dashed border-violet-200 bg-violet-50/50 p-5">
        <label className="block text-sm font-black text-slate-800">Import a 3D model (.glb / VRM)</label>
        <p className="mt-1 text-xs text-slate-600">Download the GLB from a model source, then import it here. Maximum file size: 80 MB. VRM files use the GLB container and can be inspected here too.</p>
        <input type="file" accept=".glb,.vrm,model/gltf-binary" disabled={busy} onChange={(event) => importFile(event.target.files?.[0])} className="mt-3 block w-full text-sm" />
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <p role="status" className="text-sm text-slate-700">{busy ? 'Working…' : status}</p>
        <button onClick={exportManifest} disabled={!assets.length} className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-bold disabled:opacity-40">Export asset manifest</button>
      </div>

      <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
        <h3 className="font-black text-slate-900">My reusable models ({assets.length})</h3>
        <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search your library…" className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm sm:w-64" />
      </div>

      {!filtered.length ? (
        <div className="mt-3 rounded-xl bg-slate-50 p-6 text-center text-sm text-slate-500">No models imported yet. Download a suitable GLB from one of the libraries above and import it here.</div>
      ) : (
        <div className="mt-3 grid gap-3 lg:grid-cols-2">
          {filtered.map((asset) => (
            <article key={asset.id} className="rounded-xl border border-slate-200 p-4">
              {editingId === asset.id ? (
                <div className="space-y-3">
                  <input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="Asset name" className="w-full rounded-lg border p-2 text-sm" />
                  <div className="grid gap-2 sm:grid-cols-2">
                    <select value={draft.category} onChange={(e) => setDraft({ ...draft, category: e.target.value })} className="rounded-lg border p-2 text-sm"><option value="character">Character</option><option value="animal">Animal</option><option value="prop">Prop / object</option><option value="environment">Environment</option><option value="other">Other</option></select>
                    <input value={draft.style} onChange={(e) => setDraft({ ...draft, style: e.target.value })} placeholder="Style / look" className="rounded-lg border p-2 text-sm" />
                  </div>
                  <input value={draft.source} onChange={(e) => setDraft({ ...draft, source: e.target.value })} placeholder="Source URL or creator" className="w-full rounded-lg border p-2 text-sm" />
                  <input value={draft.license} onChange={(e) => setDraft({ ...draft, license: e.target.value })} placeholder="Licence (CC0, CC-BY...)" className="w-full rounded-lg border p-2 text-sm" />
                  <input value={draft.attribution} onChange={(e) => setDraft({ ...draft, attribution: e.target.value })} placeholder="Required attribution / creator credit" className="w-full rounded-lg border p-2 text-sm" />
                  <input value={draft.tags} onChange={(e) => setDraft({ ...draft, tags: e.target.value })} placeholder="Tags, comma separated" className="w-full rounded-lg border p-2 text-sm" />
                  <textarea value={draft.customizationNotes} onChange={(e) => setDraft({ ...draft, customizationNotes: e.target.value })} placeholder="How should we customize this model later? Clothing, colours, textures, proportions…" className="min-h-20 w-full rounded-lg border p-2 text-sm" />
                  <div className="flex gap-2"><button onClick={saveEdit} className="rounded-lg bg-violet-700 px-3 py-2 text-xs font-bold text-white">Save profile</button><button onClick={() => setEditingId('')} className="rounded-lg border px-3 py-2 text-xs font-bold">Cancel</button></div>
                </div>
              ) : (
                <>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div><h4 className="font-black text-slate-900">{asset.name}</h4><p className="mt-1 text-xs text-slate-500">{asset.fileName} · {(asset.size / 1024 / 1024).toFixed(1)} MB · {asset.category}</p></div>
                    <span className={`rounded-full px-2 py-1 text-[10px] font-black ${asset.inspection.hasRig ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>{asset.inspection.hasRig ? 'RIG DETECTED' : 'NO RIG DETECTED'}</span>
                  </div>
                  <div className="mt-3 grid grid-cols-3 gap-2 text-center">
                    {[[asset.inspection.meshes, 'Meshes'], [asset.inspection.materials, 'Materials'], [asset.inspection.joints, 'Joints']].map(([value, label]) => <div key={label} className="rounded-lg bg-slate-50 p-2"><strong className="block text-sm">{value}</strong><span className="text-[10px] text-slate-500">{label}</span></div>)}
                  </div>
                  <p className="mt-2 text-xs text-slate-600">{asset.inspection.animations.length ? `Animations: ${asset.inspection.animations.join(', ')}` : 'No embedded animation clips detected.'}</p>
                  <p className="mt-1 text-xs text-slate-500">Licence: {asset.license}</p>
                  {asset.customizationNotes ? <p className="mt-2 rounded-lg bg-violet-50 p-2 text-xs text-violet-900">Prep notes: {asset.customizationNotes}</p> : null}
                  <div className="mt-3 flex flex-wrap gap-2"><button onClick={() => beginEdit(asset)} className="rounded-lg border px-3 py-2 text-xs font-bold">Customize profile</button><button onClick={() => download(asset)} className="rounded-lg border px-3 py-2 text-xs font-bold">Download GLB</button><button onClick={() => remove(asset)} className="rounded-lg border border-red-200 px-3 py-2 text-xs font-bold text-red-700">Remove</button></div>
                </>
              )}
            </article>
          ))}
        </div>
      )}

      <p className="mt-4 text-xs leading-5 text-slate-500">Current boundary: this phase stores and inspects original GLB files and their preparation metadata in this browser. It does not yet render the models, alter mesh geometry/material pixels, auto-rig characters or sync assets between devices. Record the exact source and licence for every downloaded model before using it commercially.</p>
    </section>
  );
}
