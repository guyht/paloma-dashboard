import { getTimes } from 'suncalc';

export function nightSpans(
  start: number,
  end: number,
  latitude: number,
  longitude: number,
) {
  const day = 86400000;
  const changes = new Map<number, boolean>();
  // Include adjacent solar days so windows beginning or ending at night are clipped correctly.
  for (let time = start - day; time <= end + day; time += day) {
    const { sunrise, sunset } = getTimes(new Date(time), latitude, longitude);
    if (sunrise) changes.set(sunrise.getTime(), false);
    if (sunset) changes.set(sunset.getTime(), true);
  }
  const ordered = [...changes].sort(([a], [b]) => a - b);
  let night = ordered.length
    ? !ordered[0][1]
    : !!getTimes(new Date(start), latitude, longitude).alwaysDown;
  const spans: { start: number; end: number }[] = [];
  let cursor = start;
  for (const [time, afterSunset] of ordered) {
    if (time >= end) break;
    if (time > start) {
      if (night) spans.push({ start: cursor, end: time });
      cursor = time;
    }
    night = afterSunset;
  }
  if (night && cursor < end) spans.push({ start: cursor, end });
  return spans;
}
