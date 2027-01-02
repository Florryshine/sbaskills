import test from 'node:test';
import assert from 'node:assert/strict';
import { getDueSocialAutopilotSlots } from '../lib/social-autopilot/schedule.mjs';

test('maps all four daily slots to Nigeria time', () => {
  const cases = [
    ['2027-01-01T23:00:00.000Z', '2027-01-02T00:00:00+01:00', 'question_of_the_day'],
    ['2027-01-02T08:00:00.000Z', '2027-01-02T09:00:00+01:00', 'notebook'],
    ['2027-01-02T15:00:00.000Z', '2027-01-02T16:00:00+01:00', 'graphic'],
    ['2027-01-02T17:00:00.000Z', '2027-01-02T18:00:00+01:00', 'carousel'],
  ];
  for (const [now, key, format] of cases) {
    const due = getDueSocialAutopilotSlots(new Date(now));
    assert.equal(due.length, 1);
    assert.equal(due[0].slotKey, key);
    assert.equal(due[0].format, format);
  }
});

test('does not replay an old slot outside the grace window', () => {
  assert.deepEqual(getDueSocialAutopilotSlots(new Date('2027-01-02T08:21:00.000Z')), []);
});

test('keeps the midnight slot attached to the correct Nigeria calendar date', () => {
  const due = getDueSocialAutopilotSlots(new Date('2027-01-02T23:19:00.000Z'));
  assert.equal(due[0]?.localDate, '2027-01-03');
});
