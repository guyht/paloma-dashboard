import type { Samples } from './telemetry';

const paths = [
  'environment.wind.speedTrue',
  'environment.wind.speedApparent',
  'navigation.speedOverGround',
  'environment.depth.belowKeel',
];
type TrendPoint = { time: number; value: number | null };
export type Trends = Record<string, TrendPoint[]>;
const windowMs = 60000;

/** Retain at most one sample per second for each plotted instrument. */
export function appendTrends(
  current: Trends,
  samples: Samples,
  now: number,
): Trends {
  let result = current;
  for (const path of paths) {
    const sample = samples[path];
    if (!sample || sample.time < now - windowMs || sample.time > now + 1000)
      continue;
    const points = current[path] ?? [];
    const last = points.at(-1);
    if (last && sample.time < last.time) continue;
    const value =
      typeof sample.value === 'number' && Number.isFinite(sample.value)
        ? sample.value
        : null;
    if (last?.time === sample.time && last.value === value) continue;
    const second = Math.floor(sample.time / 1000);
    const kept = points.filter(
      (p) => p.time >= now - windowMs && Math.floor(p.time / 1000) < second,
    );
    if (result === current) result = { ...current };
    result[path] = [...kept, { time: sample.time, value }];
  }
  return result;
}

export function trendPath(points: TrendPoint[], now: number) {
  const recent = points.filter(
    (p) => p.time >= now - windowMs && p.time <= now,
  );
  const values = recent.flatMap((p) => (p.value === null ? [] : [p.value]));
  if (values.length < 2) return '';
  const min = Math.min(...values),
    range = Math.max(...values) - min;
  let previous = -Infinity;
  const segments: string[] = [];
  for (const { time, value } of recent) {
    if (value === null) {
      previous = -Infinity;
      continue;
    }
    const x = 100 * (1 - (now - time) / windowMs);
    const y = range ? 16 - ((value - min) / range) * 14 : 9;
    segments.push(
      (time - previous >= 10000 ? 'M' : 'L') +
        x.toFixed(2) +
        ' ' +
        y.toFixed(2),
    );
    previous = time;
  }
  return segments.some((command) => command.startsWith('L'))
    ? segments.join(' ')
    : '';
}
