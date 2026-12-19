import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyZachTopic, resolveZachV2Asset, resolveZachEnvironment, validateZachPrimitiveRecipe, ZACH_ASSET_REGISTRY } from '../lib/zach-3d/v2-foundations.mjs';

test('classifies varied topics into all supported production types',()=>{
 const cases=[
  ['A proposal dinner surprise','story'],['Throwing a spear at the edge of the universe','science-space'],
  ['How the human heart pumps blood','biology-body'],['The rise of the Roman Empire','history-place'],
  ['How a jet engine works','process-machine'],['Why inflation changes prices','data-economics'],
  ['What is infinity?','abstract'],
 ];
 for(const [topic,type] of cases) assert.equal(classifyZachTopic(topic),type,topic);
});
test('registry resolves golden-fixture props and prevents planet/plane substring collision',()=>{
 for(const name of ['velvet ring box','spear','sword','wine glass','plate','candle','ring','tray','spaceship','black hole','galaxy','planet-earth']) {
  assert.equal(resolveZachV2Asset(name).status,'resolved',name);
 }
 assert.equal(resolveZachV2Asset('planet-earth').asset.id,'planet-earth');
});
test('unknown assets fail closed to a labelled primitive rather than a crate substitution',()=>{
 const result=resolveZachV2Asset('unobtainium engine');
 assert.equal(result.status,'unresolved');
 assert.equal(result.fallback.label,'unobtainium engine');
 assert.equal(result.substituted,false);
});
test('unknown assets can be expressed as bounded data-only procedural recipes',()=>{
 const result=resolveZachV2Asset('unusual machine',{recipe:{parts:[{shape:'cylinder',position:[0,0,0],scale:[1,2,1]}]}});
 assert.equal(result.status,'recipe');
 assert.throws(()=>validateZachPrimitiveRecipe({parts:[{shape:'javascript',position:[0,0,0]}]}),/unsupported shape/);
 assert.throws(()=>validateZachPrimitiveRecipe({parts:[{shape:'box',position:[999,0,0]}]}),/bounded/);
});
test('space kits never request a floor and all assets record a licence and source',()=>{
 for(const key of ['space','cosmos','nebula','galaxy']) assert.equal(resolveZachEnvironment(key).kit.floor,null);
 for(const entry of ZACH_ASSET_REGISTRY) { assert.ok(entry.licence); assert.ok(entry.source); assert.ok(entry.bounds.length===3); }
});
