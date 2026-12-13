import test from 'node:test';
import assert from 'node:assert/strict';
import { buildStickFigureAudioBed } from '../lib/stick-figure/audio-mix.mjs';

test('Stick Figure creates deterministic procedural music and transition SFX',()=>{
 const plan={scenes:[
  {start:0,end:2,transition:'cut',effects:['sparkle']},
  {start:2,end:4,transition:'whip',effects:['impact','dust']}
 ]};
 const a=buildStickFigureAudioBed(plan,4,1234),b=buildStickFigureAudioBed(plan,4,1234);
 assert.ok(Buffer.isBuffer(a.musicBuffer));
 assert.equal(a.musicBuffer.toString('ascii',0,4),'RIFF');
 assert.equal(a.soundEffects.length,4);
 assert.deepEqual(a.soundEffects.map(x=>[x.type,x.at]),b.soundEffects.map(x=>[x.type,x.at]));
 assert.throws(()=>buildStickFigureAudioBed({scenes:[]},4),/valid Stick Figure/);
});
