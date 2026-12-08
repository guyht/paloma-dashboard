import test from 'node:test';
import assert from 'node:assert/strict';
import { hours, range, ageText } from '../src/instruments/readings.ts';

test('every rail history is a 24-hour window that retains missing hours and direction', () => {
  const now = 50 * 3600000;
  const buckets = { 26: { ssS: 65, ssN: 1 }, 27: { ssS: 0, ssN: 1 }, 39: { g: 7.3, sx: -2, sy: 0, n: 2 },
    50: { g: 0, ssS: 1.5, ssN: 2, ps: 12, pn: 3 } };
  const gust = hours('gust', buckets, now), soc = hours('soc', buckets, now);
  // The design's sparkline says "24 h", so gust is 24 hours too, not the old 12.
  assert.equal(gust.length, 24);
  assert.deepEqual(gust[0], { hour: 27, value: null, bearing: null });
  assert.deepEqual(gust[12], { hour: 39, value: 7.3, bearing: -90 });
  assert.equal(gust.at(-1).hour, 50);
  assert.equal(gust.at(-1).value, 0);
  assert.deepEqual(range('gust', gust), { bottom: 0, top: 10 });
  assert.equal(soc.length, 24);
  assert.equal(soc[0].value, 0);
  assert.equal(soc[1].value, null);
  assert.equal(soc.at(-1).value, 75);
  assert.deepEqual(range('soc', soc), { bottom: 0, top: 75 });
  assert.deepEqual(range('soc', hours('soc', { 50: { ssS: 88, ssN: 1 } }, now)), { bottom: 85, top: 90 });
  assert.equal(range('soc', hours('soc', {}, now)), null);
});

test('SOG history is the hourly mean of what the GPS reported', () => {
  const now = 50 * 3600000;
  const sog = hours('sog', { 34: { ps: 12, pn: 3 }, 50: { ps: 0, pn: 0 } }, now);
  assert.equal(sog.length, 24);
  assert.deepEqual(sog.find(row => row.hour === 34), { hour: 34, value: 4, bearing: null });
  // A bucket with no samples is a gap in the line, never a zero.
  assert.deepEqual(sog.find(row => row.hour === 50), { hour: 50, value: null, bearing: null });
  assert.equal(sog.at(-1).hour, 50);
});

test('age text prints the mockup\'s seconds and never invents them', () => {
  assert.equal(ageText({ value: 14, age: 0, seconds: 3 }), '3 s');
  assert.equal(ageText({ value: 14, age: 0, seconds: 0 }), '0 s');
  assert.equal(ageText({ value: 14, age: 1, seconds: 400 }), '7 m');
  assert.equal(ageText({ value: 14, age: 2, seconds: 7200 }), '2 h');
  // No timestamp: fall back to the staleness word rather than a made-up age.
  assert.equal(ageText({ value: 14, age: 1 }), 'LATE');
  assert.equal(ageText({ value: null, age: 2, seconds: 900 }), '');
});
