import test from 'node:test';
import assert from 'node:assert/strict';
import { withTimeout } from '../lib/withTimeout.mjs';

test('returns a provider result when it completes before the deadline', async () => {
  const result = await withTimeout(async () => 'generated', 100, 'provider');
  assert.equal(result, 'generated');
});

test('rejects a stalled provider at the configured deadline', async () => {
  await assert.rejects(
    withTimeout(() => new Promise(() => {}), 10, 'Gemini'),
    /Gemini timed out after 10ms/
  );
});

test('aborts the underlying provider request when its deadline expires', async () => {
  const controller = new AbortController();
  await assert.rejects(
    withTimeout(
      () => new Promise((_, reject) => {
        controller.signal.addEventListener('abort', () => reject(new Error('aborted')));
      }),
      10,
      'Gemini',
      () => controller.abort()
    ),
    /Gemini timed out after 10ms/
  );
  assert.equal(controller.signal.aborted, true);
});

test('preserves provider errors instead of disguising them as timeouts', async () => {
  await assert.rejects(
    withTimeout(() => Promise.reject(new Error('invalid API key')), 100, 'Groq'),
    /invalid API key/
  );
});
