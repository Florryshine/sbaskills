import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read=path=>readFileSync(new URL(path,import.meta.url),'utf8');

test('production Stick Figure workspace uses its dedicated queue API and Canvas preview',()=>{
 const page=read('../app/admin/stick-figure/page.js');
 const studio=read('../components/story-animation/StickFigureStudio.jsx');
 assert.match(page,/StickFigureStudio/);
 assert.match(studio,/\/api\/admin\/stick-figure/);
 assert.match(studio,/preview\.html\?job=/);
 assert.match(studio,/Approve story and render MP4/);
 assert.ok(!studio.includes('const hasPlan=Boolean(job?.scene_plan);\\n const previewUrl'),'Studio must not contain an escaped literal newline in executable JSX');
});
test('Stick Figure route opens the production studio without the obsolete preview-only workspaces',()=>{
 const page=read('../app/admin/stick-figure/page.js');
 const studio=read('../components/story-animation/StickFigureStudio.jsx');
 assert.match(page,/StickFigureStudio/);
 assert.doesNotMatch(page,/GenerateVideo|EngineWorkspace/);
 assert.match(studio,/Your finished video will appear here/);
 assert.match(studio,/Approve story and render MP4/);
 assert.match(studio,/Open final MP4/);
});
test('Canvas renderer supports validated generated scene data while retaining the authored sample fallback',()=>{
 const index=read('../public/story-animation/stick-figure/index.html');
 const runtime=read('../public/story-animation/stick-figure/generated-shots.js');
 const preview=read('../public/story-animation/stick-figure/preview.html');
 assert.match(index,/generated-shots\.js/);
 assert.match(runtime,/SHOTS\.splice/);
 assert.match(runtime,/window\.SBA_SCENE_PLAN/);
 assert.match(preview,/\/api\/admin\/stick-figure\?id=/);
 assert.doesNotMatch(runtime,/eval\s*\(/);
});
test('queue migration isolates Stick Figure from the generic upstream worker',()=>{
 const migration=read('../supabase/migrations/20261213090000_stick_figure_production_jobs.sql');
 assert.match(migration,/template_id not in \('zach-d-films','stick-figure'\)/);
 assert.match(migration,/function public\.claim_stick_figure_job/);
 assert.match(migration,/template_id = 'stick-figure'/);
});
test('follow-up migration registers Stick Figure and prevents the generic worker from claiming it',()=>{
 const migration=read('../supabase/migrations/20261213110000_stick_figure_queue_claim_fix.sql');
 assert.match(migration,/add column if not exists topic text/i);
 assert.match(migration,/template_id = 'stick-figure'/);
 assert.match(migration,/template_id not in \('zach-d-films','stick-figure'\)/);
 assert.match(migration,/function public\.claim_stick_figure_job/);
 assert.match(migration,/grant execute on function public\.claim_stick_figure_job\(text\) to service_role/);
});
test('dedicated worker uses the original Canvas renderer, measured narration and SBA video storage',()=>{
 const worker=read('../local-video-renderer/stick-figure-worker.js');
 assert.match(worker,/claim_stick_figure_job/);
 assert.match(worker,/synthesizeLine/);
 assert.match(worker,/tools','render\.js/);
 assert.match(worker,/uploadFinalVideo/);
 assert.match(worker,/assertFinalMp4/);
 assert.match(worker,/throw error;/);
});
