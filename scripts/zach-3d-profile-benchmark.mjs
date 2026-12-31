#!/usr/bin/env node
import assert from 'node:assert/strict';
import { cp, mkdir, mkdtemp, readFile, rm, symlink, writeFile, readdir, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { validateZachScenePlan } from '../lib/zach-3d/scene-contract.mjs';

const ROOT=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const ENGINE=path.join(ROOT,'vendor/claude-animation-skills/skills/zach-d-films/engine');
const KIT_MODULES=path.join(ROOT,'vendor/claude-animation-skills/kit/node_modules');
const FIXTURE=path.join(ROOT,'tests/fixtures/zach-3d-generated-plan.json');
const ARTIFACTS=path.join(ROOT,'artifacts/zach-3d-profile-benchmark');
const BENCHMARK_SECONDS=1.5; // Short representative sample; keep 1080p/30fps without a 30-minute CI benchmark.
const WORK=await mkdtemp(path.join(tmpdir(),'zach-3d-profile-'));
function probe(file){const result=spawnSync('ffprobe',['-v','error','-show_streams','-show_format','-of','json',file],{encoding:'utf8'});if(result.status!==0)throw new Error('ffprobe failed: '+result.stderr);return JSON.parse(result.stdout);}
async function run(command,args,cwd,env=process.env){
 return new Promise((resolve,reject)=>{
  const child=spawn(command,args,{cwd,env,stdio:'inherit',shell:false});
  child.once('error',reject); child.once('close',code=>code===0?resolve():reject(new Error(command+' exited with code '+code)));
 });
}
try{
 await mkdir(ARTIFACTS,{recursive:true});
 const raw=JSON.parse(await readFile(FIXTURE,'utf8'));
 const legacyPlan=validateZachScenePlan({...raw,resolution:'1080p',fps:30});
 const productionPlanInput=structuredClone(raw);
 productionPlanInput.version=2; productionPlanInput.productionType='science-space';
 productionPlanInput.resolution='1080p'; productionPlanInput.fps=30;
 for(const asset of productionPlanInput.assets){
  if(asset.type==='environment') asset.asset='space';
  else if(asset.asset==='car-sedan') asset.asset='spaceship';
  else if(asset.asset==='barbell') asset.asset='spear';
 }
 const productionPlan=validateZachScenePlan(productionPlanInput);
 const project=path.join(WORK,'engine');
 await cp(ENGINE,project,{recursive:true});
 await symlink(KIT_MODULES,path.join(project,'node_modules'),process.platform==='win32'?'junction':'dir');
 const results=[];
 for(const variant of ['v1-fast','v1-standard','v2-fast','v2-standard']){
  const v2=variant.startsWith('v2-');
  const profile=variant.endsWith('fast')?'fast':'standard';
  const plan=v2?productionPlan:legacyPlan;
  await writeFile(path.join(project,'generated-plan.json'),JSON.stringify(plan));
  const out=path.join(ARTIFACTS,variant); await mkdir(out,{recursive:true});
  const env={...process.env,GL:process.env.GL||'swiftshader',ANIM_BROWSER:'bundled',ZACH_3D_ENGINE_V2:v2?'1':'0',ZACH_3D_FAST_RENDER:profile==='fast'?'1':'0',ZACH_3D_STANDARD_RENDER:profile==='standard'?'1':'0'};
  const stillDir=path.join(project,'benchmark-stills-'+variant);
  await run(process.execPath,['render.mjs','stills','1,3,5',stillDir],project,env);
  const start=Date.now();
  await run(process.execPath,['render.mjs','video',path.join(out,'sample-1_5s-benchmark.mp4'),'30','0',String(BENCHMARK_SECONDS)],project,env);
  const elapsedMs=Date.now()-start, frameCount=Math.round(BENCHMARK_SECONDS*plan.fps);
  const videoInfo=probe(path.join(out,'sample-1_5s-benchmark.mp4'));
  const video=videoInfo.streams.find(stream=>stream.codec_type==='video');
  assert.equal(video.width,1080); assert.equal(video.height,1920);
  assert.ok(Math.abs(Number(video.r_frame_rate.split('/')[0])/Number(video.r_frame_rate.split('/')[1])-30)<0.1);
  assert.ok(Math.abs(Number(videoInfo.format.duration)-BENCHMARK_SECONDS)<0.6);
  const stills=await readdir(stillDir);
  assert.equal(stills.length,3,'three sample stills must be saved for '+profile);
  for(const file of stills){
   const source=path.join(stillDir,file), target=path.join(out,file);
   await cp(source,target); assert.ok((await stat(target)).size>1024);
  }
  results.push({variant,engine:v2?'v2':'v1',profile,resolution:'1080p',width:1080,height:1920,fps:30,durationSeconds:BENCHMARK_SECONDS,planDurationSeconds:plan.durationSeconds,frames:frameCount,totalRenderMs:elapsedMs,msPerFrame:Number((elapsedMs/frameCount).toFixed(2)),stills});
  console.log('[zach-3d-profile] '+profile+' '+elapsedMs+'ms total '+(elapsedMs/frameCount).toFixed(2)+'ms/frame');
 }
 await writeFile(path.join(ARTIFACTS,'benchmark-results.json'),JSON.stringify({createdAt:new Date().toISOString(),engine:'v1-and-v2',profiles:results},null,2));
 console.log('[zach-3d-profile] PASS: v1/v2 fast/standard 1080x1920 1.5-second samples rendered; stills and timing report saved.');
}finally{await rm(WORK,{recursive:true,force:true});}
