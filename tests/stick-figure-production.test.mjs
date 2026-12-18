import test from 'node:test';
import assert from 'node:assert/strict';
import { validateStickFigureRequest, validateStickFigureScript, validateStickFigureScenePlan } from '../lib/stick-figure/scene-contract.mjs';

const request=validateStickFigureRequest({topic:'Why do we dream?',durationSeconds:30});
const script=validateStickFigureScript({
 title:'Why We Dream',hook:'Why do we dream?',narration:'The brain stays active while we sleep. Dreams can combine memory and emotion.',
 beats:[
  {id:'b1',narration:'The brain stays active',visualIntent:'A sleeping character as a glowing brain remains active.'},
  {id:'b2',narration:'while we sleep.',visualIntent:'Show a character resting while the brain remains lit.'},
  {id:'b3',narration:'Dreams can combine',visualIntent:'A character sees memories appearing around them.'},
  {id:'b4',narration:'memory and emotion.',visualIntent:'The character connects a memory with an emotion.'}
 ],factualNotes:[]
},30);
const makePlan=()=>({version:1,title:script.title,aspectRatio:'9:16',fps:30,durationSeconds:5.2,characters:[{id:'host',name:'Host',color:'#e0392f',hat:'none'}],scenes:script.beats.map((beat,i)=>({
 id:'s'+(i+1),start:i*1.3,end:(i+1)*1.3,narration:beat.narration,environment:i<2?'night':'abstract',transition:i===2?'whip':'cut',caption:beat.narration,camera:{},characters:[{characterId:'host',pose:i===0?'idle':'think',expression:i===3?'happy':'curious'}],props:[],effects:[]
}))});

test('request contract defaults to the original vertical 30fps preview format',()=>{
 assert.equal(request.aspectRatio,'9:16'); assert.equal(request.fps,30); assert.equal(request.resolution,'1080p');
});
test('request rejects empty topics and unsupported runtimes',()=>{
 assert.throws(()=>validateStickFigureRequest({topic:'  '}),/Topic/);
 assert.throws(()=>validateStickFigureRequest({topic:'Dreams',durationSeconds:300}),/Duration/);
 assert.throws(()=>validateStickFigureRequest({topic:'Dreams',aspectRatio:'16:9'}),/9:16/);
});
test('script contract requires 4–24 contiguous narration beats that reproduce the full script',()=>{
 assert.throws(()=>validateStickFigureScript({...script,beats:[{id:'x',narration:'Missing a sentence',visualIntent:'x'}]},30),/4–24/);
});
test('scene plan validates character references, timings, actions and narration fidelity',()=>{
 const plan=makePlan();
 const valid=validateStickFigureScenePlan(plan,request,script);
 assert.equal(valid.scenes.length,4);
 assert.equal(valid.durationSeconds,5.2);
 plan.scenes[2].characters[0].characterId='missing';
 assert.throws(()=>validateStickFigureScenePlan(plan,request,script),/Unknown character/);
});
test('scene plan rejects runtime that does not match narration',()=>{
 const plan=makePlan();plan.scenes.forEach((scene,i)=>{scene.start=i*.5;scene.end=(i+1)*.5;});
 assert.throws(()=>validateStickFigureScenePlan(plan,request,script),/runtime|contiguous/i);
});


test('scene-plan clamps model-authored character, prop and camera coordinates to the canvas',()=>{
 const plan=makePlan();
 plan.scenes[0].characters[0].x=1400;
 plan.scenes[0].characters[0].y=2100;
 plan.scenes[0].characters[0].scale=1200;
 plan.scenes[0].props=[{type:'book',x:-50,y:2400,scale:9,label:'Book'}];
 plan.scenes[0].camera={x:1400,y:-20,zoom:2,drift:120};
 const valid=validateStickFigureScenePlan(plan,request,script);
 assert.equal(valid.scenes[0].characters[0].x,1000);
 assert.equal(valid.scenes[0].characters[0].y,1880);
 assert.equal(valid.scenes[0].characters[0].scale,900);
 assert.equal(valid.scenes[0].props[0].x,0);
 assert.equal(valid.scenes[0].props[0].y,1920);
 assert.equal(valid.scenes[0].props[0].scale,4);
 assert.equal(valid.scenes[0].camera.x,1080);
 assert.equal(valid.scenes[0].camera.y,0);
 assert.equal(valid.scenes[0].camera.zoom,1.5);
 assert.equal(valid.scenes[0].camera.drift,80);
});
