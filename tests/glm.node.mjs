import test from 'node:test';
import assert from 'node:assert/strict';
import {
  listedFiles,
  glmFile,
  liveEnd,
  flashWindow,
  decodeFlashes,
  windowStarts,
  interval,
} from '../src/glm.ts';

test('GLM listings only use exact requested GOES-East keys across year boundaries', () => {
  const start = Date.UTC(2027, 0, 1);
  const previous = start - interval;
  assert.equal(glmFile(previous).folder, 'GLM-L2-LCFA/2026/365/23/');
  assert.equal(glmFile(start).prefix, 'GLM-L2-LCFA/2027/001/00/OR_GLM-L2-LCFA_G19_s20270010000000');
  const key = glmFile(start).prefix + '_e20270010000200_c20270010000214.nc';
  const xml = [key, key.replace('G19', 'G18'), '../' + key, glmFile(previous).prefix + key.slice(-35)]
    .map((s) => '<Key>' + s + '</Key>')
    .join('');
  assert.deepEqual([...listedFiles(xml, [start])], [[start, key]]);
  assert.equal(liveEnd(start + 14999), previous);
  assert.equal(liveEnd(start + 15000), start);
});

test('individual flashes use unsigned packed times, reject invalid positions and degraded data', () => {
  const lon = new Float32Array([-80, -81, NaN, -82]);
  const lat = new Float32Array([9, 10, 8, 9]);
  const time = new Int16Array([50000, 20000, 20000, 20000]);
  const flags = new Int16Array([0, 0, 0, 1]);
  assert.deepEqual(decodeFlashes(100000, lon, lat, time, flags, 0.00038, -5), [
    [-80, 9, 114000],
    [-81, 10, 102600],
  ]);
  assert.throws(() => decodeFlashes(0, lon, lat, time, flags.slice(1), 1, 0));
});

test('history isolates three minutes, distinguishes missing from quiet and drops newer observations', () => {
  const end = Date.UTC(2026, 11, 22, 5);
  const starts = windowStarts(end);
  const frames = new Map(starts.map((t) => [t, []]));
  assert.equal(flashWindow(frames, end).missing.length, 0);
  frames.set(starts[0], [
    [-79, 10, end - 1],
    [-79, 10, end + 1],
  ]);
  frames.set(starts.at(-1), [[-78, 10, end - 181000]]);
  assert.deepEqual(flashWindow(frames, end).points, [[-79, 10, end - 1]]);
  assert.deepEqual(flashWindow(frames, end - 60000).points, [[-78, 10, end - 181000]]);
  frames.delete(starts[0]);
  assert.equal(flashWindow(frames, end).latest, end - interval);
  assert.deepEqual(flashWindow(frames, end).missing, [starts[0]]);
  assert.equal(flashWindow(frames, end + 180000).latest, 0);
});
