import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSceneAssetQuery } from '../lib/image-explainer/research.mjs';

test('creates short, subtopic-specific searches rather than repeating the parent subject', () => {
  const subject = 'Human heart';
  assert.equal(buildSceneAssetQuery({
    headline: 'The aorta',
    visual: { asset_search: ['Aorta anatomy'] },
  }, subject), 'aorta anatomy');
  assert.equal(buildSceneAssetQuery({
    headline: 'Vena cava',
    visual: { asset_search: ['Vena cava diagram'] },
  }, subject), 'vena cava diagram');
  assert.equal(buildSceneAssetQuery({
    headline: 'Pulmonary artery',
    visual: { asset_search: [] },
  }, subject), 'pulmonary artery anatomy');
});

test('keeps a parent-subject query when the scene itself explains the parent topic', () => {
  assert.equal(buildSceneAssetQuery({
    headline: 'Heart overview',
    visual: { asset_search: [] },
  }, 'Human heart'), 'heart anatomy');
});

test('does not turn narration sentences into long search queries', () => {
  const query = buildSceneAssetQuery({
    headline: 'Aorta',
    purpose: 'Explain how oxygenated blood leaves the left ventricle',
    narration: 'The aorta carries oxygenated blood from the left ventricle to the rest of the body.',
    visual: { asset_search: [] },
  }, 'Human heart');
  assert.equal(query, 'aorta anatomy');
  assert.ok(query.split(/\s+/).length <= 5);
});

// ── Regression: approved assets must never be silently dropped from the video ──
import { buildExplainerTimeline } from '../lib/image-explainer/timeline.mjs';
test('an approved asset whose title does not match any scene keywords is still placed in a scene', () => {
  const scenes=[{id:'s1',headline:'Intro',narration:'Heart overview.',visual:{asset_search:['heart anatomy valves']}},{id:'s2',headline:'Flow',narration:'Blood flow.',visual:{asset_search:['blood circulation']}}];
  const clips=scenes.map((s,i)=>({scene_index:i,scene_id:s.id,storage_path:`a/${i}.mp3`,duration_seconds:4,words:[]}));
  const approved=[{id:'x1',title:'IMG_2044 unrelated filename',tags:'',media_url:'https://images.pexels.com/a.jpg',media_type:'image',review_status:'approved',license_verified:true,reviewed_at:'2026-12-03T10:00:00Z'}];
  const t=buildExplainerTimeline({script:{review_status:'admin_reviewed',scenes},narrationManifest:{clips,review_status:'approved'},approvedAssets:approved,components:[],imageDimensions:{width:1000,height:800},fps:30});
  const placed=t.scenes.flatMap(s=>s.supporting_assets.map(a=>a.id));
  assert.deepEqual(placed,['x1']);
  assert.deepEqual(t.asset_report,{approved:1,placed:1});
});
test('an asset pinned to a scene is always used in that scene regardless of keywords', () => {
  const scenes=[{id:'s1',visual:{asset_search:['alpha']}},{id:'s2',visual:{asset_search:['beta']}}];
  const clips=scenes.map((s,i)=>({scene_index:i,scene_id:s.id,storage_path:`a/${i}.mp3`,duration_seconds:3,words:[]}));
  const approved=[{id:'p1',scene_id:'s2',title:'zzz',media_url:'https://images.pexels.com/b.jpg',media_type:'image',review_status:'approved',license_verified:true,reviewed_at:'2026-12-03T10:00:00Z'}];
  const t=buildExplainerTimeline({script:{review_status:'admin_reviewed',scenes},narrationManifest:{clips,review_status:'approved'},approvedAssets:approved,components:[],imageDimensions:{width:1000,height:800},fps:30});
  assert.equal(t.scenes[1].supporting_assets[0].id,'p1');
  assert.equal(t.scenes[0].supporting_assets.length,0);
});

test('an unreviewed, unrelated candidate is still rejected by the relevance gate', () => {
  const scenes=[{id:'s1',visual:{asset_search:['vena cava diagram']}}];
  const clips=[{scene_index:0,scene_id:'s1',storage_path:'a/0.mp3',duration_seconds:3,words:[]}];
  const car={id:'car',scene_id:'s1',title:'Red sports car',tags:'racing',media_url:'https://images.pexels.com/c.jpg',media_type:'image',review_status:'approved',license_verified:true};
  const t=buildExplainerTimeline({script:{review_status:'admin_reviewed',scenes},narrationManifest:{clips,review_status:'approved'},approvedAssets:[car],components:[],imageDimensions:{width:1000,height:800},fps:30});
  assert.equal(t.scenes[0].supporting_assets.length,0);
});

import { approvedAssetsFromBundle } from '../lib/image-explainer/assets.mjs';
test('human review stamp survives normalization so the timeline can honour the approval', () => {
  const bundle={assets:[{id:'a1',title:'Aorta',media_type:'image',media_url:'https://images.pexels.com/a.jpg',source_url:'https://www.pexels.com/photo/1/',license:'Pexels License',review_status:'approved',license_verified:true,reviewed_at:'2026-12-03T10:00:00.000Z'}]};
  const out=approvedAssetsFromBundle(bundle);
  assert.equal(out.length,1);
  assert.equal(out[0].reviewed_at,'2026-12-03T10:00:00.000Z');
});
