import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
const read = (p) => readFileSync(resolve(process.cwd(), p), 'utf8');
test('original renderers are connected to SBA durable jobs and shared video storage', () => {
  const worker = read('local-video-renderer/upstream-template-worker.js');
  const route = read('app/api/admin/template-studio/render/route.js');
  const migration = read('supabase/migrations/20261212000000_upstream_template_render_jobs.sql');
  assert.match(worker, /buildUpstreamTemplate/); assert.match(worker, /uploadFinalVideo/);
  assert.match(worker, /claim_upstream_template_job/); assert.match(worker, /media_files/);
  assert.match(worker, /\.env\.local/); assert.match(route, /getAdminUser/);
  assert.match(route, /upstream_template_jobs/); assert.match(route, /delete spec\.out/);
  assert.match(route, /delete spec\.template/);
  assert.match(migration, /create table if not exists public\.upstream_template_jobs/);
  assert.match(migration, /for update skip locked/); assert.match(migration, /grant execute .*service_role/);
});
test('renderer setup installs original dependencies without optional voice model downloads', () => {
  const setup = read('vendor/claude-animation-skills/kit/setup.sh');
  assert.match(setup, /npm install/); assert.match(setup, /fetching GSAP/);
  assert.match(setup, /hyperframes@0\.8\.34/);
  assert.equal(existsSync(resolve(process.cwd(), 'vendor/claude-animation-skills/kit/anim.py')), true);
});
test('upstream queue supports queued work and stale worker lease recovery', () => {
  const sql = read('supabase/migrations/20261212000000_upstream_template_render_jobs.sql');
  assert.match(sql, /status = 'queued'/);
  assert.match(sql, /heartbeat_at < now\(\) - interval '10 minutes'/);
});
