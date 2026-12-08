import test from 'node:test';
import assert from 'node:assert/strict';
import { hours, range } from '../src/instruments/readings.ts';

test('gust, SOG and SOC history retain missing hours, direction and both legacy SOC scales', () => {
  const now = 50 * 3600000;
  const buckets = { 26: { ssS: 65, ssN: 1 }, 27: { ssS: 0, ssN: 1 }, 39: { g: 7.3, sx: -2, sy: 0, n: 2 },
    50: { g: 0, ssS: 1.5, ssN: 2, ps: 12, pn: 4 } };
  const gust = hours('gust', buckets, now), soc = hours('soc', buckets, now);
  // A 24-hour sparkline: the first bucket is 23 hours before the current one.
  assert.equal(gust.length, 24);
  assert.deepEqual(gust[0], { hour: 27, value: null, bearing: null });
  assert.deepEqual(gust[12], { hour: 39, value: 7.3, bearing: -90 });
  assert.equal(gust.at(-1).value, 0);
  assert.deepEqual(range('gust', gust), { bottom: 0, top: 10 });
  assert.equal(soc.length, 24);
  assert.equal(soc[0].value, 0);
  assert.equal(soc[1].value, null);
  assert.equal(soc.at(-1).value, 75);
  assert.deepEqual(range('soc', soc), { bottom: 0, top: 75 });
  assert.deepEqual(range('soc', hours('soc', { 50: { ssS: 88, ssN: 1 } }, now)), { bottom: 85, top: 90 });
  assert.equal(range('soc', hours('soc', {}, now)), null);
  // Speed over ground keeps the mean the dashboard sampled, in knots.
  const sog = hours('sog', buckets, now);
  assert.equal(sog.length, 24);
  assert.equal(sog.at(-1).value, 3);
  assert.equal(sog[0].value, null);
});
