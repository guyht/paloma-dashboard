import type { Point } from './traffic';
import { leg, validPoint } from './routes.svelte';
import { nearLongitude } from './navigation';
import {
  cellAt,
  coversForecastTime,
  frameAt,
  nearestFrame,
  sample,
  staleForecast,
  type Grid,
  type Layer,
  type Manifest,
  type loadFrame,
} from './weather';
const hour = 3600000;
export const metrics = ['wind', 'gust', 'wave'] as const;
// A great-circle midpoint, never a navigable course or a suggested route.
export function transect(a: Point, b: Point, speed: number) {
  const nm = leg(a, b).nm;
  const rad = Math.PI / 180,
    lat = a[1] * rad,
    end = b[1] * rad,
    delta = (nearLongitude(b[0], a[0]) - a[0]) * rad;
  const x = Math.cos(lat) + Math.cos(end) * Math.cos(delta),
    y = Math.cos(end) * Math.sin(delta);
  const mid: Point = [
    nearLongitude(a[0] + Math.atan2(y, x) / rad, 0),
    Math.atan2(Math.sin(lat) + Math.sin(end), Math.hypot(x, y)) / rad,
  ];
  return {
    nm,
    points: [a, mid, b],
    duration: nm === 0 ? 6 * hour : (nm / speed) * hour,
  };
}
// Keep the original waypoint order. Bisect on the sphere so every moving leg
// has an interior sample and no time interval is longer than a model step.
export function routeProfile(route: Point[], speed: number) {
  if (!Number.isFinite(speed) || speed <= 0 || route.length < 2 || !route.every(validPoint)) return;
  const points: Point[] = [route[0]];
  const elapsed = [0], legs = [0], fractions = [0];
  let nm = 0;
  for (let i = 1; i < route.length; i++) {
    const a = route[i - 1], b = route[i];
    const length = leg(a, b).nm;
    if (!length) continue;
    const steps = 2 ** Math.max(1, Math.ceil(Math.log2(length / speed / 3)));
    // Never truncate a passage and describe the remaining part as covered.
    if (points.length + steps > 1025) return;
    const append = (from: Point, to: Point, count: number, end: number) => {
      if (count > 1) {
        const mid = transect(from, to, speed).points[1];
        append(from, mid, count / 2, end - count / 2);
        append(mid, to, count / 2, end);
      } else {
        points.push(to);
        fractions.push(end / steps);
        elapsed.push(((nm + length * (end / steps)) / speed) * hour);
        legs.push(i);
      }
    };
    append(a, b, steps, steps);
    nm += length;
  }
  if (!nm) return;
  return { points, elapsed, legs, fractions, nm, duration: elapsed.at(-1)! };
}
export type RouteProfile = NonNullable<ReturnType<typeof routeProfile>>;
export type WindowRow = {
  offset: number;
  points: { eta: number; valid?: string; values: (number | null)[] }[];
  max: (number | null)[];
  cached: boolean;
  failed: boolean;
};
export async function compareWindows(
  feed: Manifest,
  line: ReturnType<typeof transect> | RouteProfile,
  reference: number,
  now: number,
  offsets: number[],
  load: typeof loadFrame,
  signal: AbortSignal,
) {
  const wind = feed.layers.wind;
  const route = 'elapsed' in line;
  const scan = route ? AbortSignal.any([signal, AbortSignal.timeout(12_000)]) : signal;
  type Metric = (typeof metrics)[number];
  const jobs = new Map<Layer['frames'][number], { key: Metric; l: Layer; index: number }>();
  const frames = new Map<Layer['frames'][number], Grid>();
  const rows = offsets.map((offset) => ({
    offset,
    points: line.points.map((p, i) => {
      // Zero on the chart clock always returns to live, even from a paused timeline.
      const eta =
        (offset === 0 ? now : reference + offset * hour) +
        ('elapsed' in line ? line.elapsed[i] : (line.duration * i) / 2);
      const valid =
        wind && coversForecastTime(wind, eta)
          ? wind.frames[nearestFrame(wind, eta)].valid
          : undefined;
      // No interpolation across a hole, substitution of another run or end clamping.
      const covered = valid && Math.abs(Date.parse(valid) - eta) <= 1.5 * hour;
      const matches = metrics.map((key) => {
        const l = feed.layers[key];
        if (
          !wind ||
          !l ||
          !covered ||
          staleForecast(l, feed.maxAgeMinutes, now) ||
          cellAt(l, p) === null
        )
          return;
        if (
          wind.retrieved
            ? l.retrieved !== wind.retrieved
            : !wind.run || !l.run || Date.parse(l.run) !== Date.parse(wind.run)
        )
          return;
        if (!coversForecastTime(l, eta)) return;
        const index = frameAt(l, valid),
          frame = l.frames[index];
        if (!frame) return;
        if (!jobs.has(frame)) jobs.set(frame, { key, l, index });
        return { l, frame };
      });
      return { p, eta, valid: covered ? valid : undefined, matches };
    }),
  }));
  // Only transects share an iterator. A route reserves one worker per metric.
  const shared = jobs.entries();
  async function worker(metric: Metric) {
    for (const [frame, { key, l, index }] of route ? jobs : shared) {
      if (route && key !== metric) continue;
      signal.throwIfAborted();
      if (scan.aborted) return;
      try {
        const request = AbortSignal.any([scan, AbortSignal.timeout(9000)]);
        const grid = await load(l, index, request);
        if (!route || !request.aborted) frames.set(frame, grid);
      } catch {
        signal.throwIfAborted();
      }
    }
  }
  if (route) {
    // Cache operations can outlive the fetch signal. Don't wait for a late grid.
    scan.throwIfAborted();
    const stopped = new Promise<void>((resolve) => {
      scan.addEventListener('abort', () => resolve(), { once: true });
    });
    await Promise.race([Promise.all(metrics.map(worker)), stopped]);
  } else {
    await Promise.all(metrics.map(worker));
  }
  signal.throwIfAborted();
  return rows.map(({ offset, points }): WindowRow => {
    let cached = feed.cached,
      failed = false;
    const readings = points.map(({ p, eta, valid, matches }) => ({
      eta,
      valid,
      values: matches.map((m) => {
        if (!m) return null;
        const grid = frames.get(m.frame);
        if (!grid) {
          // A match without a grid failed or was still queued at the deadline.
          failed = true;
          return null;
        }
        cached ||= !!grid.cached;
        return sample(m.l, grid, p) ?? null;
      }),
    }));
    const max = metrics.map((_, j) => {
      const ns = readings.map((r) => r.values[j]);
      return ns.every((n) => n !== null) ? Math.max(...ns) : null;
    });
    return { offset, points: readings, max, cached, failed };
  });
}
