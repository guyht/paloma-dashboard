import type { Field, Grid, Layer } from './weather';

export function animatedField(field: Field) {
  return field === 'wind' || field === 'current' || field === 'gust' || field === 'wave' || field === 'swell';
}

export type WeatherFrame = { layer: Layer; index: number; grid: Grid };

// One validated manifest owns the grid geometry and publication. Its ordered
// frame list is immutable, even when a new run reuses the same file names.
const timelines = new WeakMap<Layer, { times: number[]; intervals: number[]; shortest: number }>();

export function windBracket(layer: Layer, time: number): [number, number] | undefined {
  let timeline = timelines.get(layer);
  if (!timeline) {
    const times = layer.frames.map(f => Date.parse(f.valid));
    const intervals = times.slice(1).map((t, i) => t - times[i]);
    const shortest = intervals.reduce((a, b) => b > 0 ? Math.min(a, b) : a, Infinity);
    timeline = { times, intervals, shortest };
    timelines.set(layer, timeline);
  }
  const { times, intervals, shortest } = timeline;
  const right = times.findIndex(t => t >= time);
  if (right === -1) return;
  if (time === times[right]) return [right, right];
  const left = right - 1;
  if (left < 0) return;
  const span = intervals[left];
  const cadence = layer.cadenceMinutes;
  if (cadence !== undefined) {
    if (!Number.isFinite(cadence) || span !== cadence * 60000) return;
  } else if (span !== shortest && intervals[left - 1] !== span && intervals[right] !== span) return;
  return [left, right];
}

export function windAt(a: WeatherFrame, b: WeatherFrame, time: number): Grid | undefined {
  return forecastAt('wind', a, b, time);
}

export function forecastAt(field: Field, a: WeatherFrame, b: WeatherFrame, time: number): Grid | undefined {
  const { layer } = a;
  if (layer !== b.layer || (layer.origin && layer.origin.field !== field)) return;
  const start = Date.parse(layer.frames[a.index]?.valid);
  const end = Date.parse(layer.frames[b.index]?.valid);
  if (time === start) return a.grid;
  if (time === end) return b.grid;
  const pair = windBracket(layer, time);
  if (!pair || pair[0] !== a.index || pair[1] !== b.index) return;
  const count = layer.width * layer.height;
  if (a.grid.values.length !== count || b.grid.values.length !== count) return;
  const weight = (time - start) / (end - start);
  if (field !== 'wind' && field !== 'current') {
    const angular = field === 'waveDirection' || field === 'swellDirection';
    const values = a.grid.values.map((u, i) => {
      const v = b.grid.values[i];
      if (u == null || v == null || !Number.isFinite(u) || !Number.isFinite(v)) return null;
      // Preserve an unchanged observation exactly, including signed origin
      // labels. The motion renderer independently rejects invalid bearings.
      if (u === v) return u;
      if (!angular) return u + (v - u) * weight;
      if (u < 0 || u > 360 || v < 0 || v > 360) return null;
      // Bearings are circular. Opposing trains have no unique turn.
      const delta = (v - u + 540) % 360 - 180;
      return Math.abs(delta) === 180 ? null : (u + delta * weight + 360) % 360;
    });
    return { values, cached: a.grid.cached || b.grid.cached };
  }
  if (a.grid.north?.length !== count || b.grid.north?.length !== count) return;
  const values = new Array<number | null>(count);
  const north = new Array<number | null>(count);
  for (let i = 0; i < count; i++) {
    const u = a.grid.values[i], v = a.grid.north[i];
    const x = b.grid.values[i], y = b.grid.north[i];
    if (u == null || v == null || x == null || y == null ||
        !Number.isFinite(u) || !Number.isFinite(v) || !Number.isFinite(x) || !Number.isFinite(y)) {
      values[i] = north[i] = null;
      continue;
    }
    values[i] = u + (x - u) * weight;
    north[i] = v + (y - v) * weight;
  }
  return { values, north, cached: a.grid.cached || b.grid.cached };
}
