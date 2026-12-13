import test from 'node:test';
import assert from 'node:assert/strict';
import { validateStickFigureRequest, validateStickFigureScript, validateStickFigureScenePlan } from '../lib/stick-figure/scene-contract.mjs';

const request=validateStickFigureRequest({topic:'Why do we dream?',durationSeconds:30});
const script=validateStickFigureScript({
 title:'Why We Dream',hook:'Why do we dream?',narration:'The brain stays active while we sleep. Dreams can combine memory and emotion.',
 beats:[
  {id:'b1',narration:'The brain stays active while we sleep.',visualIntent:'A character sleeps as a glowing brain remains active.'},
  {id:'b2',narration:'Dreams can combine memory and emotion.',visualIntent:'A character sees memories and emotion symbols.'}
 ],factualNotes:[]
},30);

test('request contract defaults to the original vertical 30fps preview format',()=>{
 assert.equal(request.aspectRatio,'9:16'); assert.equal(request.fps,30); assert.equal(request.resolution,'1080p');
});
test('request rejects empty topics and unsupported runtimes',()=>{
 assert.throws(()=>validateStickFigureRequest({topic:'  '}),/Topic/);
 assert.throws(()=>validateStickFigureRequest({topic:'Dreams',durationSeconds:300}),/Duration/);
});
test('script contract requires contiguous narration beats that reproduce the full script',()=>{
 assert.throws(()=>validateStickFigureScript({...script,beats:[{id:'x',narration:'Missing a sentence',visualIntent:'x'}]},30),/4–24/);
});
test('scene plan validates references, timings, actions and narration fidelity',()=>{
 const plan={version:1,title:script.title,aspectRatio:'9:16',fps:30,durationSeconds:2,characters:[{id:'host',name:'Host',color:'#e0392f',hat:'none'}],scenes:[
  {id:'s1',start:0,end:1,narration:script.beats[0].narration,environment:'classroom',transition:'cut',caption:'the brain',camera:{},characters:[{characterId:'host',pose:'think',expression:'curious'}],props:[],effects:[]},
  {id:'s2',start:1,end:2,narration:script.beats[1].narration,environment:'abstract',transition:'whip',caption:'memory and emotion',camera:{},characters:[{characterId:'host',pose:'point',expression:'happy'}],props:[],effects:[]}
 ]};
 assert.throws(()=>validateStickFigureScenePlan(plan,request,script),/runtime|closely match/i);
 plan.scenes[1].characters[0].characterId='missing';
 assert.throws(()=>validateStickFigureScenePlan(plan,request,script),/Unknown character/);
});
