import { numericHistory, type NumericRow } from './numeric-history';
import { readRecordingWindow } from './records';
import { apparentAnglePath, windDirectionPath } from './telemetry';
const interval = 600000;
const trueWind = ['environment.wind.speedTrue', windDirectionPath];
const apparentWind = ['environment.wind.speedApparent', apparentAnglePath];

export async function loadWind(
  vessel: string,
  now: number,
  signal: AbortSignal,
) {
  const start = now - 12 * interval;
  const [local, server] = await Promise.all([
    readRecordingWindow(vessel, start, now).catch(() => []),
    numericHistory(
      vessel,
      start,
      now,
      [...trueWind, ...apparentWind],
      10,
      'last',
      signal,
    ).catch(() => []),
  ]);
  const merged = new Map<number, NumericRow>();
  for (const row of [...local, ...server]) {
    const time = Math.floor(row.time / 10000) * 10000;
    merged.set(time, {
      time,
      readings: { ...merged.get(time)?.readings, ...row.readings },
    });
  }
  return [...merged.values()];
}

export function windBins(rows: NumericRow[], end: number, relative: boolean) {
  const [speed, angle] = relative ? apparentWind : trueWind;
  return Array.from({ length: 12 }, (_, i) => {
    const start = end - (12 - i) * interval;
    let total = 0,
      n = 0,
      x = 0,
      y = 0;
    for (const { readings, time } of rows) {
      if (time < start || time >= start + interval) continue;
      const v = readings[speed],
        a = readings[angle];
      if (!Number.isFinite(v) || v < 0) continue;
      total += v;
      n++;
      if (
        v > 0 &&
        Number.isFinite(a) &&
        (!relative || Math.abs(a) <= Math.PI)
      ) {
        x += Math.cos(a);
        y += Math.sin(a);
      }
    }
    return {
      start,
      speed: n ? total / n : undefined,
      angle: Math.hypot(x, y) > 1e-6 ? Math.atan2(y, x) : undefined,
    };
  });
}
