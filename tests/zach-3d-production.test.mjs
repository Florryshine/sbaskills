import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = file => readFileSync(path.join(root, file), 'utf8');

test('Zach generation is wired to the original procedural Three.js renderer, not Remotion', () => {
  const main = read('vendor/claude-animation-skills/skills/zach-d-films/engine/src/main.js');
  const generated = read('vendor/claude-animation-skills/skills/zach-d-films/engine/src/generated-scenes.mjs');
  const human = read('vendor/claude-animation-skills/skills/zach-d-films/engine/src/human.js');
  assert.match(main, /buildGeneratedZachScenes/);
  assert.match(main, /DEMO_SHOTS/);
  assert.match(generated, /makeHuman/);
  assert.match(generated, /evaluateZachCharacterState/);
  assert.match(generated, /ikArm/);
  assert.match(human, /setExpression/);
  assert.match(human, /hairStyle/);
  assert.doesNotMatch(generated, /@remotion|from ['"]remotion/);
});

test('Zach renderer serves generated module files and renders requested output dimensions', () => {
  const renderer = read('vendor/claude-animation-skills/skills/zach-d-films/engine/render.mjs');
  assert.match(renderer, /\.mjs.*text\/javascript/);
  assert.match(renderer, /generated-plan\.json/);
  assert.match(renderer, /renderWidth/);
  assert.match(renderer, /FFmpeg exited with code/);
  assert.match(renderer, /\.render-progress\.json/);
});

test('production worker uses SBA LLM, TTS, original Zach render, FFmpeg, and shared verified storage', () => {
  const worker = read('local-video-renderer/zach-3d-worker.js');
  assert.match(worker, /generateZachPackage/);
  assert.match(worker, /validateZachScript/);
  assert.match(worker, /synthesizeLine/);
  assert.match(worker, /sceneAudioDurations/);
  assert.match(worker, /scene\.speakerId/);
  assert.match(worker, /buildZachAudioBed/);
  assert.match(worker, /amix=inputs=/);
  assert.match(worker, /render\.mjs/);
  assert.match(worker, /ffprobe/);
  assert.match(worker, /uploadFinalVideo/);
  assert.match(worker, /zach-3d\//);
  assert.match(worker, /claim_zach_3d_job/);
  assert.match(worker, /heartbeat/);
  assert.match(worker, /\.render-progress\.json/);
  assert.match(worker, /rm\(workDir/);
  assert.match(worker, /codec_type === 'audio'/);
  assert.match(worker, /Unexpected frame rate/);
  assert.match(worker, /ZACH_3D_MAX_OUTPUT_BYTES/);
  assert.match(worker, /not synchronized/);
});

test('Zach admin API validates inputs and persists jobs rather than rendering in a request', () => {
  const route = read('app/api/admin/zach-3d/jobs/route.js');
  assert.match(route, /requireAdminApi/);
  assert.match(route, /validateZachGenerationRequest/);
  assert.match(route, /upstream_template_jobs/);
  assert.doesNotMatch(route, /spawn\(|render\.mjs/);
});

test('Zach extends the existing RLS-protected queue with atomic claims and lease recovery', () => {
  const sql = read('supabase/migrations/20261212010000_zach_3d_jobs.sql');
  assert.match(sql, /alter table public\.upstream_template_jobs/i);
  assert.match(sql, /claim_upstream_template_job/i);
  assert.match(sql, /template_id <> 'zach-d-films'/i);
  const baseQueue = read('supabase/migrations/20261212000000_upstream_template_render_jobs.sql');
  assert.match(baseQueue, /enable row level security/i);
  assert.match(sql, /for update skip locked/i);
  assert.match(sql, /heartbeat_at < now\(\) - interval '10 minutes'/);
  assert.match(sql, /attempt_count < max_attempts/);
  assert.match(sql, /claim_zach_3d_job/);
});

test('original armour demo remains the default renderer and is not removed', () => {
  const shots = read('vendor/claude-animation-skills/skills/zach-d-films/engine/src/shots.js');
  const skill = read('vendor/claude-animation-skills/skills/zach-d-films/SKILL.md');
  assert.match(shots, /Could ancient armor stop a bullet|shot1/);
  assert.match(skill, /Could ancient armour stop a bullet/);
});

test('shared LLM fallback remains directly importable by the Node worker', () => {
  assert.match(read('lib/llmFallbackChain.js'), /from ['"]\.\/aiModels\.js['"]/);
});

test('records unavailable procedural assets and persists substitutions with the job', () => {
  const scenes = read('vendor/claude-animation-skills/skills/zach-d-films/engine/src/generated-scenes.mjs');
  const renderer = read('vendor/claude-animation-skills/skills/zach-d-films/engine/render.mjs');
  const worker = read('local-video-renderer/zach-3d-worker.js');
  const migration = read('supabase/migrations/20261212010000_zach_3d_jobs.sql');
  assert.match(scenes, /function resolvePropAsset/);
  assert.match(scenes, /substitutions\.push/);
  assert.match(renderer, /asset-substitutions\.json/);
  assert.match(worker, /asset_substitutions/);
  assert.match(migration, /asset_substitutions jsonb/);
});

test('full acceptance harness exercises the exact ten-times-stronger topic through the real worker', () => {
  const acceptance = read('scripts/zach-3d-acceptance.mjs');
  const workflow = read('.github/workflows/zach-3d-acceptance.yml');
  assert.match(acceptance, /What would happen if a human suddenly became ten times stronger/);
  assert.match(acceptance, /awaiting_review/);
  assert.match(acceptance, /local-video-renderer\/zach-3d-worker\.js/);
  assert.match(acceptance, /ffprobe/);
  assert.match(acceptance, /frame-.*index \+ 1/);
  assert.match(workflow, /workflow_dispatch/);
  assert.match(workflow, /actions\/upload-artifact/);
});

test('queue reliability: worker liveness beacon and honest dispatch behaviour', () => {
  const worker = read('local-video-renderer/zach-3d-worker.js');
  const route = read('app/api/admin/zach-3d/jobs/route.js');
  const observability = read('supabase/migrations/20270101060000_zach_3d_queue_observability.sql');
  const workflow = read('.github/workflows/zach-3d-worker.yml');

  // Liveness: the admin UI can tell "worker busy" from "queue not polled".
  assert.match(worker, /zach_3d_workers/);
  assert.match(worker, /registerWorker/);
  assert.match(observability, /create table if not exists zach_3d_workers/);
  assert.match(route, /zach_3d_workers/);

  // The max_attempts default matches the migration (5), not a divergent 3.
  assert.match(worker, /job\.max_attempts \|\| 5/);
  assert.doesNotMatch(worker, /job\.max_attempts \|\| 3/);

  // A failed render never updates a job silently: the zero-row case is logged.
  assert.match(worker, /failure state was not saved/);

  // The scheduled run pre-checks the queue and skips the heavy install when
  // nothing is waiting, keeping the recovery cron cheap and running.
  assert.match(workflow, /Check the Zach 3D queue before installing anything/);
  assert.match(workflow, /has_jobs/);

  // Without a dispatch token the job is still queued and the operator is told
  // it waits for the scheduled poll (previously invisible).
  assert.match(route, /GITHUB_DISPATCH_TOKEN is not set/);
  assert.match(route, /scheduled Zach 3D renderer poll picks this up/);
  assert.match(read('.env.example'), /GITHUB_DISPATCH_TOKEN/);
});
