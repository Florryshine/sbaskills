import test from 'node:test';
import assert from 'node:assert/strict';
import { failureDisposition } from './cartoon-job-policy.js';

test('requeues a failed job while attempts remain', () => {
  assert.deepEqual(failureDisposition({ attempt_count: 1, max_attempts: 3 }), {
    canRetry: true,
    nextStatus: 'queued',
    nextStage: 'queued',
    nextMessage: 'Attempt 1 failed; queued for retry.',
  });
});

test('stops retrying at the configured maximum', () => {
  const result = failureDisposition({ attempt_count: 3, max_attempts: 3 });
  assert.equal(result.canRetry, false);
  assert.equal(result.nextStatus, 'failed');
  assert.equal(result.nextStage, 'failed');
});

test('uses safe defaults when legacy jobs omit retry counters', () => {
  assert.equal(failureDisposition({}).canRetry, true);
});
