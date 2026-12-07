import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

process.env.SUPABASE_URL = 'http://127.0.0.1:54321';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-service-key';
const require = createRequire(import.meta.url);
const { updateClaimedJob } = require('../local-video-renderer/character-worker.js');

function fakeClient(result) {
  const calls = { filters: [], patch: null };
  const query = {
    update(patch) { calls.patch = patch; return this; },
    eq(column, value) { calls.filters.push([column, value]); return this; },
    select() { return this; },
    async maybeSingle() { return result; },
  };
  return { calls, from(table) { calls.table = table; return query; } };
}

test('character worker writes are scoped to job id, claim token and active lease', async () => {
  const db = fakeClient({ data: { id: 'job-1' }, error: null });
  await updateClaimedJob(
    { id: 'job-1', claim_token: 'lease-abc' },
    { stage: 'uploading' },
    'test stage',
    db,
  );
  assert.equal(db.calls.table, 'character_animation_jobs');
  assert.deepEqual(db.calls.filters, [
    ['id', 'job-1'],
    ['claim_token', 'lease-abc'],
    ['status', 'rendering'],
  ]);
  assert.equal(db.calls.patch.stage, 'uploading');
});

test('character worker refuses to update after its claim token is no longer current', async () => {
  const db = fakeClient({ data: null, error: null });
  await assert.rejects(
    updateClaimedJob({ id: 'job-2', claim_token: 'expired-token' }, { stage: 'completed' }, 'completion', db),
    /lease was lost/,
  );
});
