import { instrumentGroups, coordinates, positionPath, previousHumidityPath } from './telemetry';
import { validPoint } from './routes.svelte';
import { maxFixInterval, type RecordPoint } from './records';

const paths = [
  positionPath,
  previousHumidityPath,
  ...new Set(
    instrumentGroups.flatMap((group) =>
      group.channels.map((channel) => channel[1]),
    ),
  ),
];

export async function readHistoryWindow(
  vessel: string,
  instant: number,
  signal: AbortSignal,
): Promise<RecordPoint[]> {
  const from = instant - 2 * 3600000;
  const to = Math.min(Date.now(), instant + 600000);
  const query = new URLSearchParams({
    context: vessel,
    from: new Date(from).toISOString(),
    to: new Date(to).toISOString(),
    resolution: '10',
    paths: paths.map((path) => path + ':last').join(','),
  });
  const response = await fetch('/signalk/v2/api/history/values?' + query, {
    signal,
  });
  if (!response.ok) throw Error('Signal K history unavailable');
  const data = await response.json();
  if (
    ![vessel, 'vessels.self'].includes(data.context) ||
    !Array.isArray(data.values) ||
    !Array.isArray(data.data)
  )
    throw Error('Invalid history response');
  const columns = data.values.map(
    (entry: { path?: string } | null) => entry?.path,
  );
  const positionColumn = columns.indexOf(positionPath);
  if (positionColumn < 0) return [];
  const points = new Map<number, RecordPoint>();
  for (const row of data.data) {
    if (!Array.isArray(row) || row.length !== columns.length + 1) continue;
    const time = Date.parse(row[0]);
    const raw = row[positionColumn + 1];
    const position = validPoint(raw) ? raw : coordinates(raw);
    if (!position || !Number.isFinite(time) || time < from || time > to)
      continue;
    const readings: Record<string, number> = {};
    for (let i = 0; i < columns.length; i++) {
      const path = columns[i],
        value = row[i + 1];
      if (paths.includes(path) && Number.isFinite(value))
        readings[path] = value;
    }
    points.set(time, { vessel, time, position, readings });
  }
  return [...points.values()].sort((a, b) => a.time - b.time);
}

export function atInstant(rows: RecordPoint[], instant: number) {
  let sample = -1;
  let closest = Infinity;
  for (const [index, row] of rows.entries()) {
    const distance = Math.abs(row.time - instant);
    if (distance <= 5000 && distance < closest) {
      closest = distance;
      sample = index;
    }
    if (row.time >= instant) break;
  }
  if (sample < 0) return null;
  let first = sample,
    last = sample;
  while (first > 0 && rows[first].time - rows[first - 1].time <= maxFixInterval) first--;
  while (
    last + 1 < rows.length &&
    rows[last + 1].time - rows[last].time <= maxFixInterval
  )
    last++;
  return { track: rows.slice(first, last + 1), sample: sample - first };
}
