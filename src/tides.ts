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
  if (series.length < 2 || time < Date.parse(series[0].time)) return;
  const end = series.findIndex(
    (sample, i) => i > 0 && Date.parse(sample.time) >= time,
  );
  if (end < 1) return;
  const before = series[end - 1],
    after = series[end];
  const start = Date.parse(before.time),
    duration = Date.parse(after.time) - start;
  if (duration <= 0 || duration > 3600000) return;
  const change = after.level - before.level;
  return {
    height: before.level + change * ((time - start) / duration),
    rate: (change * 3600000) / duration,
  };
}
