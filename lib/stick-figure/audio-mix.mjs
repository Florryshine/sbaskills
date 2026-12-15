import { buildMusicPlan } from '../motion/direction-engine.js';
import { renderMusicBed } from '../motion/audio/music.js';
import { buildSfxKit } from '../motion/audio/sfx.js';

function stableSeed(value) {
  let seed=2166136261;
  for(const char of String(value||'stick-figure')){seed^=char.charCodeAt(0);seed=Math.imul(seed,16777619);}
  return seed>>>0;
}

export function buildStickFigureAudioBed(scenePlan,totalDuration,seed=7) {
  if(!scenePlan||!Array.isArray(scenePlan.scenes)||!scenePlan.scenes.length||!Number.isFinite(totalDuration)||totalDuration<1||totalDuration>150) {
    throw new TypeError('A valid Stick Figure scene plan and measured narration duration are required.');
  }
  const actualSeed=(Number.isFinite(seed)?seed:stableSeed(seed))>>>0;
  const scenes=scenePlan.scenes.map((scene,index)=>({
    durationSeconds:scene.end-scene.start,
    isOutro:index===scenePlan.scenes.length-1,
  }));
  const musicPlan=buildMusicPlan({
    direction:{id:'stick-figure-2d',musicKit:'bright'},
    scenes,seed:actualSeed,totalDuration,overrideStyle:'bright',
  });
  const music=renderMusicBed({
    musicPlan,totalDuration,narrationWindows:[{start:0,end:totalDuration}],seed:actualSeed,
  });
  const cues=[];
  for(const scene of scenePlan.scenes) {
    if(scene.transition==='whip')cues.push({type:'whoosh',at:Math.max(0,scene.start-.16),volume:.28});
    if(scene.transition==='impact')cues.push({type:'impact',at:scene.start,volume:.22});
    if(scene.effects?.includes('sparkle'))cues.push({type:'shimmer',at:Math.min(totalDuration-.2,scene.start+.18),volume:.22});
    if(scene.effects?.includes('impact'))cues.push({type:'impact',at:Math.min(totalDuration-.2,scene.start+.12),volume:.24});
    if(scene.effects?.includes('dust'))cues.push({type:'pop',at:Math.min(totalDuration-.2,scene.start+.12),volume:.18});
    if(scene.effects?.includes('glow'))cues.push({type:'shimmer',at:Math.min(totalDuration-.2,scene.start+.25),volume:.16});
  }
  const kit=buildSfxKit([...new Set(cues.map(cue=>cue.type))],actualSeed);
  const soundEffects=cues.map(cue=>{
    const sound=kit[cue.type];
    if(!sound?.buffer)throw new Error('No procedural Stick Figure SFX generator exists for '+cue.type+'.');
    return {...cue,buffer:sound.buffer,durationSeconds:sound.durationSeconds};
  });
  return {musicBuffer:music.wav,musicDurationSeconds:music.durationSeconds,soundEffects,seed:actualSeed};
}
