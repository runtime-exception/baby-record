import assert from 'node:assert/strict';
import { test } from 'node:test';
import { nextOccurrence, subsequentOccurrence, localDay } from '../src/modules/scheduled-tasks/schedule';

process.env.TZ = 'Asia/Shanghai';

test('12:00 starts on the same local day only while the time is in the future', () => {
  assert.equal(nextOccurrence('12:00', new Date('2026-12-07T03:59:59Z')).toISOString(), '2026-12-07T04:00:00.000Z');
  assert.equal(nextOccurrence('12:00', new Date('2026-12-07T04:00:00Z')).toISOString(), '2026-12-08T04:00:00.000Z');
});

test('daily progression and idempotency use the family calendar date', () => {
  const occurrence = new Date('2026-12-31T17:20:00Z');
  assert.equal(localDay(occurrence), '2027-01-01');
  assert.equal(subsequentOccurrence('01:20', occurrence).toISOString(), '2027-01-01T17:20:00.000Z');
});
