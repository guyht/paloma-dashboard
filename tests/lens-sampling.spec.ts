import { test, expect } from '@playwright/test';
import { compareWindows, transect } from '../src/lens';
import type { Layer, Manifest } from '../src/weather';
const start = Date.UTC(2026, 0, 1);
const hr = 3600000;
function layer(values: (number | null)[], run = start): Layer {
  return {
    bounds: [0, 0, 2, 2],
    width: 3,
    height: 3,
    run: new Date(run).toISOString(),
    frames: values.map((v, i) => ({
      valid: new Date(start + i * 3 * hr).toISOString(),
      url: '',
      grid: { values: Array(9).fill(v) },
    })),
  };
}
function feed(): Manifest {
  return {
    source: 'test',
    cached: false,
    maxAgeMinutes: 360,
    layers: {
      wind: layer([10, 13, 11]),
      gust: layer([12, 16, 14]),
      wave: layer([1, 2, 1]),
    },
  };
}
const line = transect([1, 1], [1, 1], 6);
const load = async (l: Layer, i: number) => l.frames[i].grid!;
const run = (m: Manifest) =>
  compareWindows(
    m,
    line,
    start,
    start,
    [0, 6],
    load,
    new AbortController().signal,
  );
test('compare samples, not just the destination; no clamping beyond coverage', async () => {
  const [live] = await compareWindows(
    feed(),
    line,
    start - hr,
    start,
    [0],
    load,
    new AbortController().signal,
  );
  expect(live.points[0].eta).toBe(start);
  const [first, last] = await run(feed());
  expect(first.max).toEqual([13, 16, 2]);
  expect(last.max).toEqual([null, null, null]);
  expect(first.points.map((p) => p.eta)).toEqual([
    start,
    start + 3 * hr,
    start + 6 * hr,
  ]);
  const west = transect([179, 0], [-179, 0], 6);
  expect(Math.abs(west.points[1][0])).toBeCloseTo(180);
  expect(west.duration / hr).toBeCloseTo(20, 0);
});
test('a missing wave cell, different run, stale wind or a hole must not imply benign conditions', async () => {
  const m = feed();
  m.layers.wave = layer([2, null, 1]);
  m.layers.gust = layer([10, 11, 12], start - hr);
  expect((await run(m))[0].max).toEqual([13, null, null]);
  m.layers.wind!.frames.splice(1, 1);
  expect((await run(m))[0].max[0]).toBeNull();
  const stale = await compareWindows(
    feed(),
    line,
    start,
    start + 12 * hr,
    [0],
    load,
    new AbortController().signal,
  );
  expect(stale[0].max).toEqual([null, null, null]);
});
