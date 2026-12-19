import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { classifyZachTopic, resolveZachV2Asset, resolveZachEnvironment, validateZachPrimitiveRecipe, ZACH_ASSET_REGISTRY } from '../lib/zach-3d/v2-foundations.mjs';
import { validateZachScript } from '../lib/zach-3d/pipeline.mjs';
import { VOICES } from '../lib/podcastTTS.js';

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
 assert.equal(result.recipe.licence,'SBA-original-procedural'); assert.ok(result.recipe.source);
 assert.throws(()=>validateZachPrimitiveRecipe({parts:[{shape:'javascript',position:[0,0,0]}]}),/unsupported shape/);
 assert.throws(()=>validateZachPrimitiveRecipe({parts:[{shape:'box',position:[0,0,0],url:'https://bad.example/model.glb'}]}),/non-data field/);
 assert.throws(()=>validateZachPrimitiveRecipe({parts:[{shape:'box',position:[999,0,0]}]}),/bounded/);
 assert.throws(()=>validateZachPrimitiveRecipe({parts:[{shape:'curve',points:[[0,0,0],[999,0,0]]}]}),/bounded/);
});
test('space kits never request a floor and all assets record a licence and source',()=>{
 for(const key of ['space','cosmos','nebula','galaxy']) assert.equal(resolveZachEnvironment(key).kit.floor,null);
 for(const entry of ZACH_ASSET_REGISTRY) { assert.ok(entry.licence); assert.ok(entry.source); assert.ok(entry.bounds.length===3); assert.doesNotMatch(entry.source,/^https?:/); }
});

test('v2 request mode is opt-in and standard rendering requires explicit selection', async()=>{
 const {validateZachGenerationRequest,validateZachScenePlan}=await import('../lib/zach-3d/scene-contract.mjs');
 const v1=validateZachGenerationRequest({topic:'Explain gravity'});
 assert.equal(v1.productionMode,false); assert.equal(v1.renderProfile,'fast');
 assert.throws(()=>validateZachGenerationRequest({topic:'A normal v1 topic',renderProfile:'standard'}),/only available in Zach 3D v2/);
 const v2=validateZachGenerationRequest({topic:'Throwing a spear at the edge of the universe',productionMode:true,renderProfile:'standard'});
 assert.equal(v2.productionType,'science-space'); assert.equal(v2.renderProfile,'standard');
 const plan={version:2,productionType:'science-space',title:'Universe',durationSeconds:1,aspectRatio:'9:16',fps:30,characters:[{id:'narrator',appearance:{gender:'neutral',skinTone:'medium',hair:'short',outfit:'shirt'},voiceId:'host_a'}],assets:[{id:'space',type:'environment',asset:'space'}],scenes:[{id:'s1',start:0,end:1,narration:'Space bends.',characters:['narrator'],environment:'space',props:[],actions:[],camera:{position:[0,1,5],lookAt:[0,1,0],movement:'static'},lighting:'dramatic',effects:[],captions:[],soundEffects:[],transition:'cut'}]};
 assert.equal(validateZachScenePlan(plan).version,2);
 const unsafe=structuredClone(plan); unsafe.assets[0].asset='https://example.com/model.glb';
 assert.throws(()=>validateZachScenePlan(unsafe),/URLs or executable payloads/);
 const executable=structuredClone(plan); executable.scenes[0].actions=[{characterId:'narrator',type:'idle',start:0,end:1,script:'fetch(https://bad.example)'}];
 assert.throws(()=>validateZachScenePlan(executable),/not permitted in a data-only v2 plan/);
});

test('browser-bundled registry stays byte-identical to the server validator registry',async()=>{
 const [server,browser]=await Promise.all([
  readFile(new URL('../lib/zach-3d/v2-foundations.mjs',import.meta.url),'utf8'),
  readFile(new URL('../vendor/claude-animation-skills/skills/zach-d-films/engine/src/v2-foundations.mjs',import.meta.url),'utf8'),
 ]);
 assert.equal(browser,server);
});

test('v2 story writer enforces all five dramatic beats and dialogue voice diversity',()=>{
 const script={title:'Dinner Surprise',hook:'A ring changes everything.',narration:'He hides the ring. She arrives. The truth comes out.',factualNotes:[],beats:[
  {id:'b1',role:'want',narration:'He wants to propose.',visualIntent:'He opens a velvet ring box.'},
  {id:'b2',role:'obstacle',narration:'He loses his nerve.',visualIntent:'He hides the box.'},
  {id:'b3',role:'escalation',narration:'The evening grows tense.',visualIntent:'He grips his pocket.'},
  {id:'b4',role:'reversal',narration:'The box is empty.',visualIntent:'She opens the box.'},
  {id:'b5',role:'final-image',narration:'She returns the ring.',visualIntent:'She places the ring inside.'},
 ]};
 assert.doesNotThrow(()=>validateZachScript(script,60,150,'story'));
 assert.throws(()=>validateZachScript({...script,beats:script.beats.slice(1)},60,150,'story'),/missing roles/);
 assert.deepEqual(Object.keys(VOICES).sort(),['host_a','host_b','host_c','host_d','host_e','host_f']);
});

test('classifier covers a broad cross-section of 30 unrelated subjects',()=>{
 const cases=[
  ['A waiter brings a surprise dinner','story'],['A lost wedding ring','story'],['A story about the final train home','story'],['A proposal goes wrong','story'],
  ['How black holes bend light','science-space'],['The solar system','science-space'],['Why magnets attract metal','science-space'],['How sound travels','science-space'],
  ['How the immune system works','biology-body'],['The human lungs','biology-body'],['How neurons send signals','biology-body'],['What DNA does','biology-body'],
  ['Cleopatra and ancient Egypt','history-place'],['The Roman Empire','history-place'],['The Great Wall of China','history-place'],['The Renaissance','history-place'],
  ['How an aircraft engine works','process-machine'],['Inside a smartphone','process-machine'],['How a refrigerator works','process-machine'],['The factory assembly line','process-machine'],
  ['What GDP measures','data-economics'],['Why inflation rises','data-economics'],['Compound interest','data-economics'],['Supply and demand','data-economics'],
  ['The meaning of infinity','abstract'],['What is free will','abstract'],['The nature of memory','abstract'],['The probability paradox','abstract'],
  ['How electricity is generated','science-space'],['How the digestive system works','biology-body'],
 ];
 for(const [topic,type] of cases) assert.equal(classifyZachTopic(topic),type,topic);
});

test('golden Dinner Surprise and Spear-at-the-Universe fixtures classify and resolve required assets',async()=>{
 const [dinner,spear]=await Promise.all([
  readFile(new URL('./fixtures/zach-3d-v2/dinner-surprise.json',import.meta.url),'utf8').then(JSON.parse),
  readFile(new URL('./fixtures/zach-3d-v2/spear-universe.json',import.meta.url),'utf8').then(JSON.parse),
 ]);
 assert.equal(classifyZachTopic(dinner.transcript,dinner.inputMode),dinner.productionType);
 assert.equal(classifyZachTopic(spear.transcript,spear.inputMode),spear.productionType);
 for(const name of [...dinner.requiredAssets,...spear.requiredAssets]) assert.equal(resolveZachV2Asset(name).status,'resolved',name);
 for(const name of [...dinner.requiredEnvironments,...spear.requiredEnvironments]) {
  const resolved=resolveZachEnvironment(name); assert.equal(resolved.substituted,false,name);
  assert.ok(resolved.kit.licence); assert.ok(resolved.kit.source);
 }
});


test('narrative and science questions do not silently default to process-machine',()=>{
 assert.equal(classifyZachTopic('A girl finds a lost puppy'),'story');
 assert.equal(classifyZachTopic('How do vaccines work?'),'biology-body');
 assert.equal(classifyZachTopic('Why is the sky blue?'),'science-space');
 assert.equal(classifyZachTopic('How do volcanoes erupt?'),'science-space');
 assert.equal(classifyZachTopic('Why do we sleep?'),'biology-body');
 assert.equal(classifyZachTopic('A topic with no clear category'),'unknown');
});

test('unresolved assets are explicitly marked as substitutions',()=>{
 const prop=resolveZachV2Asset('unobtainium');
 assert.equal(prop.status,'unresolved');
 assert.equal(prop.substituted,true);
 const environment=resolveZachEnvironment('unobtainium-room');
 assert.equal(environment.substituted,true);
 assert.ok(environment.reason);
});
