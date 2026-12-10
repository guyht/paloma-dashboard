export interface TideStation {
  id: string;
  name: string;
  longitude: number;
  latitude: number;
  predictions?: boolean;
  attribution?: string;
}

export interface Level {
  time: string;
  level: number;
}

export function increasingTimeline(series: Level[]) {
  return (
    series.length >= 2 &&
    series.every(
      (sample, i) =>
        Number.isFinite(sample?.level) &&
        Number.isFinite(Date.parse(sample.time)) &&
        (i === 0 || Date.parse(series[i - 1].time) < Date.parse(sample.time)),
    )
  );
}

export function tideAt(series: Level[], time: number) {
  const right = series.findIndex((sample) => Date.parse(sample.time) >= time);
  if (right < 0) return;
  const sample = series[right];
  const exact = Date.parse(sample.time) === time;
  const next = series[right + 1];
  const useNext = exact && next && Date.parse(next.time) - time <= 3600000;
  const before = useNext ? sample : series[right - 1];
  const after = useNext ? next : sample;
  if (before) {
    const start = Date.parse(before.time);
    const duration = Date.parse(after.time) - start;
    if (duration > 0 && duration <= 3600000) {
      const rate = (after.level - before.level) / duration;
      return {
        height: before.level + rate * (time - start),
        rate: rate * 3600000,
      };
    }
  }
  if (exact) return { height: sample.level, rate: undefined };
}

export function lowestTideTomorrow(
  events: (Level & { high: boolean })[],
  now: number,
) {
  const midnight = new Date(now);
  const start = midnight.setUTCHours(24, 0, 0, 0);
  const end = start + 86400000;
  let lowest: Level | undefined;
  for (const event of events) {
    const time = Date.parse(event.time);
    if (
      !event.high &&
      time >= start &&
      time < end &&
      (!lowest || event.level < lowest.level)
    )
      lowest = event;
  }
  return lowest;
}

export function predictedRange(events: (Level & { high: boolean })[], dayStart: number) {
  let high = -Infinity;
  let low = Infinity;
  for (const event of events) {
    const time = Date.parse(event.time);
    if (time < dayStart || time >= dayStart + 86400000) continue;
    if (event.high) high = Math.max(high, event.level);
    else low = Math.min(low, event.level);
  }
  return high >= low ? high - low : undefined;
}
