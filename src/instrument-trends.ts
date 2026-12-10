import { recordingInterval, type RecordPoint } from './records';
import { windDirectionPath, depthPath, type Sample, type Samples } from './telemetry';

const bearings = new Set([windDirectionPath, 'navigation.courseOverGroundTrue', 'navigation.headingTrue']);

const paths = [
  ...bearings,
  'environment.wind.speedTrue',
  'environment.wind.speedApparent',
  'navigation.speedOverGround',
  depthPath,
];
type TrendPoint = { time: number; value: number | null };
export type Trends = Record<string, TrendPoint[]>;
const windowMs = 60000;
const depthWindow = 30 * 60000;
export type Sounding = { time: number; value: number };

export function appendSounding(previous: Sounding[], sample: Sample, now: number) {
  const { time, value } = sample;
  if (typeof value !== 'number' || !Number.isFinite(value) || time < now - depthWindow || time > now)
    return previous;
  // A later sounding at least as shallow supersedes a deeper one until both expire.
  return [...previous.filter(point => point.time >= now - depthWindow && point.value < value), { time, value }];
}

export function minimumObservedDepth(soundings: Sounding[], now: number) {
  // appendSounding already excludes future samples. A new reading can arrive
  // between display clock ticks and must remain visible during that interval.
  return soundings.find(point => point.time >= now - depthWindow)?.value;
}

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

export function trendPath(path: string, points: TrendPoint[], now: number, duration = windowMs, gap = 10000) {
  let recent = points.filter(
    (p) => p.time >= now - duration && p.time <= now,
  );
  if (bearings.has(path)) {
    // Plot successive bearings on their nearest turn so crossing north is continuous.
    let last: number | undefined;
    recent = recent.map(point => {
      if (point.value === null) return point;
      const value: number = last === undefined ? point.value :
        point.value + 2 * Math.PI * Math.round((last - point.value) / (2 * Math.PI));
      last = value;
      return { time: point.time, value };
    });
  }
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
    const x = 100 * (1 - (now - time) / duration);
    const y = range ? 16 - ((value - min) / range) * 14 : 9;
    segments.push(
      (time - previous >= gap ? 'M' : 'L') +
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

export function recordedTrendPaths(rows: RecordPoint[], end: number) {
  const duration = 2 * 60 * 60 * 1000;
  const recent = rows.filter(row => row.time >= end - duration && row.time <= end);
  const lines: Record<string, string> = {};
  for (const path of paths) {
    const points = recent.map(row => ({ time: row.time, value: row.readings[path] ?? null }));
    lines[path] = trendPath(path, points, end, duration, 2 * recordingInterval);
  }
  return lines;
}

export function recordedDepthMinimum(rows: RecordPoint[], end: number) {
  const start = end - 3600000;
  let minimum = Infinity;
  for (const { time, readings } of rows) {
    const depth = readings[depthPath];
    if (time >= start && time <= end && Number.isFinite(depth)) {
      minimum = Math.min(minimum, depth);
    }
  }
  return Number.isFinite(minimum) ? minimum : undefined;
}
