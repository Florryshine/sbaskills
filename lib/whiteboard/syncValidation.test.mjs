import test from 'node:test';
import assert from 'node:assert/strict';
import { collectVisualSyncPoints, getSyncCoverageIssue, resolveSyncWordIndex } from './syncValidation.mjs';

const words = ['The', 'human', 'skeleton', 'supports', 'the', 'body.'];

test('phrase sync is case- and punctuation-insensitive', () => {
  assert.equal(resolveSyncWordIndex({ kind: 'phrase', phrase: 'HUMAN skeleton' }, words), 1);
  assert.equal(resolveSyncWordIndex({ kind: 'phrase', phrase: 'missing phrase' }, words), null);
});

test('word sync accepts valid zero-based indices only', () => {
  assert.equal(resolveSyncWordIndex({ kind: 'word', index: 0 }, words), 0);
  assert.equal(resolveSyncWordIndex({ kind: 'word', index: 5 }, words), 5);
  assert.equal(resolveSyncWordIndex({ kind: 'word', index: 6 }, words), null);
  assert.equal(resolveSyncWordIndex({ kind: 'word', index: 1.5 }, words), null);
});

test('fraction sync maps [0, 1] across the narration', () => {
  assert.equal(resolveSyncWordIndex({ kind: 'fraction', fraction: 0 }, words), 0);
  assert.equal(resolveSyncWordIndex({ kind: 'fraction', fraction: 0.5 }, words), 3);
  assert.equal(resolveSyncWordIndex({ kind: 'fraction', fraction: 1 }, words), 5);
  assert.equal(resolveSyncWordIndex({ kind: 'fraction', fraction: 1.1 }, words), null);
});

test('duplicate sync positions count once and unsynchronised fallback text is excluded', () => {
  const { syncedVisuals, syncPoints } = collectVisualSyncPoints([
    { type: 'text', text: 'fallback narration with no sync' },
    { type: 'illustration', sync: { kind: 'phrase', phrase: 'human skeleton' } },
    { type: 'bullet', sync: { kind: 'word', index: 1 } },
    { type: 'callout', sync: { kind: 'fraction', fraction: 1 } },
    { type: 'heading', sync: { kind: 'word', index: 2 } },
  ], words);

  assert.equal(syncedVisuals.length, 3);
  assert.deepEqual(syncPoints, [1, 5]);
});

test('none, missing, and unknown sync kinds are not valid spoken points', () => {
  for (const sync of [undefined, { kind: 'none' }, { kind: 'timestamp', seconds: 2 }]) {
    assert.equal(resolveSyncWordIndex(sync, words), null);
  }
});

test('coverage accepts continuous visual beats from the opening through the final words', () => {
  assert.equal(getSyncCoverageIssue([0, 8, 16, 24, 32, 39], 40), null);
});

test('coverage rejects an opening or ending stretch without a visual action', () => {
  assert.deepEqual(getSyncCoverageIssue([9, 16, 24, 32], 40), { type: 'leading-gap', gap: 9, maxGap: 8 });
  assert.deepEqual(getSyncCoverageIssue([0, 8, 16, 30], 40), { type: 'trailing-gap', gap: 9, maxGap: 8 });
});

test('coverage rejects gaps longer than eight spoken words', () => {
  assert.deepEqual(getSyncCoverageIssue([0, 9, 18], 20), { type: 'gap', gap: 9, maxGap: 8 });
});

test('short scenes do not require artificial extra visual beats', () => {
  assert.equal(getSyncCoverageIssue([0], 8), null);
});
