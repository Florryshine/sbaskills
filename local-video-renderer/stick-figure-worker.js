#!/usr/bin/env node
import 'dotenv/config';
import { createClient } from '@supabase/supabase-js';
import { hostname } from 'node:os';
import { randomUUID } from 'node:crypto';
import { cp, mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { spawn, spawnSync } from 'node:child_process';
import { generateStickFigurePackage } from '../lib/stick-figure/pipeline.mjs';
import { estimateStickFigureNarrationDuration } from '../lib/stick-figure/scene-contract.mjs';
import { synthesizeLine, getAudioExtension } from '../lib/podcastTTS.js';
import { uploadFinalVideo } from '../lib/storage/videoStorage.js';

const ROOT=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const PREVIEW=path.join(ROOT,'public/story-animation/stick-figure');
const UPSTREAM=path.join(ROOT,'vendor/claude-animation-skills/skills/stick-figure/engine');
const KIT=path.join(ROOT,'vendor/claude-animation-skills/kit');
const KIT_MODULES=path.join(KIT,'node_modules');
const SUPABASE_URL=process.env.NEXT_PUBLIC_SUPABASE_URL||process.env.SUPABASE_URL;
const SERVICE_KEY=process.env.SUPABASE_SERVICE_ROLE_KEY;
if(!SUPABASE_URL||!SERVICE_KEY)throw new Error('[stick-figure-worker] Supabase URL and service role key are required.');
const supabase=createClient(SUPABASE_URL,SERVICE_KEY,{auth:{autoRefreshToken:false,persistSession:false}});
const workerId=hostname()+'-stick-figure-'+process.pid+'-'+randomUUID().slice(0,8);
const heartbeatMs=Math.max(10000,Number(process.env.STICK_FIGURE_HEARTBEAT_MS||30000));
const timeoutMs=Math.max(120000,Math.min(Number(process.env.STICK_FIGURE_RENDER_TIMEOUT_MS||1800000),2400000));
const runOnce=process.env.STICK_FIGURE_RUN_ONCE==='1';

function run(command,args,cwd,timeout=timeoutMs,extraEnv={}) {
 return new Promise((resolve,reject)=>{
  const child=spawn(command,args,{cwd,stdio:'inherit',env:{...process.env,...extraEnv},shell:false});
  let settled=false;
  const timer=setTimeout(()=>{child.kill('SIGTERM');setTimeout(()=>child.kill('SIGKILL'),4000).unref?.();finish(new Error(command+' timed out after '+timeout+'ms'));},timeout);
  timer.unref?.();
  const finish=error=>{if(settled)return;settled=true;clearTimeout(timer);error?reject(error):resolve();};
  child.once('error',finish);child.once('close',code=>code===0?finish():finish(new Error(command+' exited with code '+code)));
 });
}
function probe(file) {
 const result=spawnSync('ffprobe',['-v','error','-show_streams','-show_format','-of','json',file],{encoding:'utf8',timeout:30000});
 if(result.error||result.status!==0)throw new Error('ffprobe failed: '+(result.error?.message||result.stderr||result.status));
 return JSON.parse(result.stdout);
}
function duration(file){const data=probe(file);return Number(data.format?.duration||data.streams?.[0]?.duration||0);}
function assertFinalMp4(file,request,expectedDuration) {
 const data=probe(file),v=data.streams?.find(x=>x.codec_type==='video'),a=data.streams?.find(x=>x.codec_type==='audio');
 if(!v||!a)throw new Error('Final Stick Figure MP4 must contain video and narration audio.');
 if(v.codec_name!=='h264'||a.codec_name!=='aac')throw new Error('Expected H.264 video and AAC audio.');
 const height=request.resolution==='720p'?1280:1920,width=request.resolution==='720p'?720:1080;
 if(v.width!==width||v.height!==height)throw new Error('Unexpected output dimensions '+v.width+'x'+v.height+'.');
 const [n,d]=String(v.r_frame_rate||'0/1').split('/').map(Number);
 if(!d||Math.abs(n/d-30)>.1)throw new Error('Expected 30 FPS output.');
 const actual=Number(data.format?.duration||v.duration||0);
 if(!actual||Math.abs(actual-expectedDuration)>.8)throw new Error('MP4 duration does not match the measured narration timeline.');
 if(Number(data.format?.size||0)<2048)throw new Error('Final MP4 is unexpectedly small.');
 return {duration:actual,bytes:Number(data.format.size),width:v.width,height:v.height,fps:n/d,videoCodec:v.codec_name,audioCodec:a.codec_name};
}
async function update(job,patch) {
 const {data,error}=await supabase.from('upstream_template_jobs').update({...patch,updated_at:new Date().toISOString()})
  .eq('id',job.id).eq('claim_token',job.claim_token).select('id').maybeSingle();
 if(error)throw new Error(error.message);if(!data)throw new Error('Stick Figure job lease was lost.');return data;
}
async function processJob(job) {
 let lostLease=false,workDir=null;
 const beat=async()=>{const {data,error}=await supabase.from('upstream_template_jobs').update({heartbeat_at:new Date().toISOString(),updated_at:new Date().toISOString()})
  .eq('id',job.id).eq('claim_token',job.claim_token).eq('status','processing').select('id').maybeSingle();
  if(error)throw new Error('Heartbeat failed: '+error.message);if(!data)throw new Error('Stick Figure job lease was lost.');};
 const timer=setInterval(()=>beat().catch(e=>{console.error('[stick-figure-worker] heartbeat:',e.message);if(/lease was lost/i.test(e.message))lostLease=true;}),heartbeatMs);timer.unref?.();
 try {
  const request=job.request||job.spec;
  if(!request||typeof request.topic!=='string')throw new Error('Queued job is missing its validated generation request.');
  if(!job.approved_at) {
   let sourceMaterial='';
   if(request.knowledgeAssetId) {
    const {data,error}=await supabase.from('knowledge_assets').select('keyword,subject,summary,raw_content,key_concepts,definitions,examples,facts').eq('id',request.knowledgeAssetId).maybeSingle();
    if(error||!data)throw new Error('Knowledge Asset could not be loaded: '+(error?.message||'not found'));
    sourceMaterial=JSON.stringify(data);
   }
   const pkg=await generateStickFigurePackage({request,sourceMaterial,onStage:async(stage)=>update(job,{stage,progress:stage==='generating_script'?5:12,stage_message:stage==='generating_script'?'Writing the spoken Stick Figure story.':'Directing the Canvas scenes and character actions.'})});
   await update(job,{script:pkg.script,scene_plan:pkg.scenePlan,status:'awaiting_review',stage:'awaiting_review',progress:20,stage_message:'Story and visual plan ready. Review before rendering.',claim_token:null,worker_id:null,claimed_at:null,heartbeat_at:null});
   console.log('[stick-figure-worker] awaiting review',job.id,pkg.script.title);
   return;
  }
  if(!job.script||!job.scene_plan)throw new Error('Approved job is missing its saved script or scene plan.');
  const scenes=job.scene_plan.scenes;
  const requestObj=request;
  await update(job,{stage:'narrating',progress:25,stage_message:'Generating Nigerian-English narration with SBA free TTS.'});
  workDir=await mkdtemp(path.join(tmpdir(),'sba-stick-figure-'+job.id+'-'));
  const audioDir=path.join(workDir,'audio');await mkdir(audioDir,{recursive:true});
  const narrationFiles=[],measured=[];
  for(let i=0;i<scenes.length;i++){
   if(lostLease)throw new Error('Stick Figure job lease was lost.');
   const scene=scenes[i];
   const audio=await synthesizeLine(scene.narration,requestObj.voiceId||'host_a','neutral');
   const ext=getAudioExtension(audio),source=path.join(audioDir,'scene-'+String(i).padStart(2,'0')+'.'+ext);
   await writeFile(source,audio);
   const wav=path.join(audioDir,'scene-'+String(i).padStart(2,'0')+'.wav');
   await run('ffmpeg',['-y','-v','error','-i',source,'-ac','1','-ar','48000',wav],workDir,120000);
   const d=duration(wav);if(!d||d<.25)throw new Error('TTS produced an invalid narration segment for scene '+(i+1));
   narrationFiles.push(wav);measured.push(d);
   await update(job,{progress:25+Math.round((i+1)/scenes.length*20),current_scene:i+1,total_scenes:scenes.length,stage_message:'Narrating scene '+(i+1)+' of '+scenes.length+'.'});
  }
  const totalDuration=measured.reduce((a,b)=>a+b,0);
  if(totalDuration>requestObj.durationSeconds*1.2)throw new Error('Measured narration is longer than the requested runtime.');
  const alignedScenes=[];let cursor=0;const words=[];
  scenes.forEach((scene,index)=>{
   const d=measured[index],start=cursor,end=start+d;alignedScenes.push({...scene,start,end});
   const tokens=scene.narration.match(/[\p{L}\p{N}’'-]+[.,!?]?/gu)||[];
   const weights=tokens.map(w=>Math.max(1,w.replace(/[^\p{L}\p{N}]/gu,'').length));
   const sum=weights.reduce((a,b)=>a+b,0)||1;let at=start;
   tokens.forEach((w,i)=>{const span=d*weights[i]/sum;words.push({w,s:Number(at.toFixed(3)),e:Number((at+span).toFixed(3)),line:index});at+=span;});
   cursor=end;
  });
  const scenePlan={...job.scene_plan,durationSeconds:totalDuration,scenes:alignedScenes,wordTimings:words};
  await update(job,{stage:'rendering',progress:50,scene_plan:scenePlan,stage_message:'Rendering the illustrated Canvas shots with the original SBA stick-figure rig.'});
  const webDir=path.join(workDir,'web');await cp(PREVIEW,webDir,{recursive:true});
  const fontDir=path.join(UPSTREAM,'template','web','fonts');
  await cp(fontDir,path.join(webDir,'fonts'),{recursive:true});
  await writeFile(path.join(webDir,'scene-plan.js'),'window.SBA_SCENE_PLAN='+JSON.stringify(scenePlan)+';\n');
  await writeFile(path.join(webDir,'words.js'),'const WORDS='+JSON.stringify(words)+';\n');
  await writeFile(path.join(webDir,'warp.js'),'window.WARP=null;\n');
  const concatArgs=[];
  for(const file of narrationFiles)concatArgs.push('-i',file);
  const labels=narrationFiles.map((_,i)=>'['+i+':a]').join('');
  await run('ffmpeg',['-y','-v','error',...concatArgs,'-filter_complex',labels+'concat=n='+narrationFiles.length+':v=0:a=1[out]','-map','[out]','-ac','1','-ar','48000',path.join(audioDir,'narration.wav')],workDir,180000);
  const renderTool=path.join(UPSTREAM,'tools','render.js');
  await run('node',[renderTool,'video',path.join(workDir,'silent.mp4')],workDir,timeoutMs,{NODE_PATH:path.join(KIT_MODULES)});
  if(lostLease)throw new Error('Stick Figure job lease was lost before final mux.');
  const output=path.join(workDir,'stick-figure.mp4');
  const height=requestObj.resolution==='720p'?1280:1920,width=requestObj.resolution==='720p'?720:1080;
  await run('ffmpeg',['-y','-v','error','-i',path.join(workDir,'silent.mp4'),'-i',path.join(audioDir,'narration.wav'),'-map','0:v:0','-map','1:a:0','-vf','scale='+width+':'+height+':flags=lanczos','-c:v','libx264','-preset','medium','-crf','18','-pix_fmt','yuv420p','-af','loudnorm=I=-16:TP=-1.5:LRA=10','-c:a','aac','-b:a','192k','-ar','48000','-shortest','-movflags','+faststart',output],workDir,timeoutMs);
  const verification=assertFinalMp4(output,requestObj,totalDuration);
  const buffer=await readFile(output);
  const uploaded=await uploadFinalVideo({supabase,bucket:'lesson-videos',storagePath:'stick-figure/'+job.id+'.mp4',buffer,contentType:'video/mp4'});
  if(lostLease)throw new Error('Job lease was lost after upload; refusing to mark a different worker as complete.');
  await update(job,{status:'completed',stage:'completed',progress:100,stage_message:'Stick Figure MP4 verified and uploaded to SBA storage.',video_url:uploaded.videoUrl,storage_path:uploaded.storagePath,storage_provider:uploaded.provider,bytes:uploaded.bytes,duration_seconds:verification.duration,completed_at:new Date().toISOString(),error_message:null,claim_token:null,worker_id:null,claimed_at:null,heartbeat_at:null});
  console.log('[stick-figure-worker] completed',job.id,uploaded.videoUrl,verification);
 } catch(error) {
  console.error('[stick-figure-worker] failed '+job.id+':',error);
  await supabase.from('upstream_template_jobs').update({status:'failed',stage:'failed',progress:100,stage_message:'Stick Figure render failed.',error_message:String(error.message||error).slice(0,3000),claim_token:null,worker_id:null,claimed_at:null,heartbeat_at:null,updated_at:new Date().toISOString()}).eq('id',job.id).eq('claim_token',job.claim_token);
 } finally {clearInterval(timer);if(workDir)await rm(workDir,{recursive:true,force:true}).catch(()=>{});}
}
async function main(){
 console.log('[stick-figure-worker] '+workerId+' starting one-job poll.');
 const {data,error}=await supabase.rpc('claim_stick_figure_job',{p_worker_id:workerId});
 if(error)throw new Error('Queue claim failed: '+error.message);
 const job=Array.isArray(data)?data[0]:data;
 if(!job){console.log('[stick-figure-worker] no queued jobs.');return;}
 console.log('[stick-figure-worker] claimed',job.id,'attempt',job.attempt_count,'approved',!!job.approved_at);
 await processJob(job);
}
main().catch(error=>{console.error('[stick-figure-worker] fatal:',error);process.exit(1);});
