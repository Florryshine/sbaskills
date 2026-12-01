import test from 'node:test';
import assert from 'node:assert/strict';
import { repairWhiteboardSyncs } from './syncRecovery.mjs';

test('adds a word sync to an unsynchronised visual without changing narration', () => {
  const input = '@title Test\\n@subject biology\\nscene title\\nheading: Test\\nnarration: The skeleton supports the human body.\\ndraw: anatomy.skeleton';
  const out = repairWhiteboardSyncs(input);
  assert.match(out, /draw: anatomy\\.skeleton word:0/);
  assert.match(out, /narration: The skeleton supports the human body\\./);
});

test('adds distinct visual timing labels across a medium narration', () => {
  const input = 'scene concept\\nnarration: The skeleton protects organs and supports movement throughout the human body.\\ndraw: anatomy.skeleton';
  const out = repairWhiteboardSyncs(input);
  assert.match(out, /draw: anatomy\\.skeleton word:0/);
  assert.match(out, /text: protects organs and word:/);
  assert.match(out, /text: human body word:/);
});

test('preserves valid existing sync references', () => {
  const input = 'scene concept\\nnarration: Bones protect organs and allow movement in the body.\\ntext: protect organs sync:"protect organs"';
  const out = repairWhiteboardSyncs(input);
  assert.match(out, /sync:"protect organs"/);
});

test('uses the narration end as a late anchor for long scenes', () => {
  const input = 'scene concept\\nnarration: One two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty twentyone twentytwo twentythree twent yfour twentyfive twentysix twent yseven twentyeight twentynine thirty thirtyone thirtytwo thirtythree thirtyfour thirtyfive thirtysix thirtyseven thirtyeight thirtynine forty fortyone fortytwo fortythree fortyfour fortyfive fortysix.\\ndraw: biology.cell';
  const out = repairWhiteboardSyncs(input);
  assert.match(out, /word:45/);
});

test('does not alter empty or non-script input', () => {
  assert.equal(repairWhiteboardSyncs(''), '');
  assert.equal(repairWhiteboardSyncs('not a script'), 'not a script');
});

test('repairs malformed word indexes on visual directives', () => {
  const input = 'scene concept\\nnarration: Cells contain a nucleus and cytoplasm.\\ntext: nucleus word:999';
  const out = repairWhiteboardSyncs(input);
  assert.match(out, /text: nucleus word:0/);
});
