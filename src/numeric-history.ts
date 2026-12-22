import { signalK } from './signal-k';
export type NumericRow = { time: number; readings: Record<string, number> };
export async function numericHistory(
  vessel: string,
  start: number,
  now: number,
  paths: string[],
  resolution: number,
  method: 'average' | 'last',
  signal: AbortSignal,
) {
  const query = new URLSearchParams({
    context: vessel,
    resolution: String(resolution),
    paths: paths.map((path) => path + ':' + method).join(','),
    from: new Date(start).toISOString(),
    to: new Date(now).toISOString(),
  });
  const response = await signalK.request('/signalk/v2/api/history/values?' + query, {
    signal,
  });
  if (!response.ok) throw Error('History unavailable');
  const { context, values, data } = await response.json();
  if (
    ![vessel, 'vessels.self'].includes(context) ||
    !Array.isArray(values) ||
    !Array.isArray(data)
  )
    throw Error('Invalid history');
  const rows = new Map<number, NumericRow>();
  const columns = values.map((column) => column?.path);
  for (const row of data) {
    if (!Array.isArray(row) || row.length !== columns.length + 1) continue;
    const time = Date.parse(row[0]);
    if (!(time >= start && time <= now)) continue;
    const readings: Record<string, number> = {};
    columns.forEach((path, i) => {
      if (
        paths.includes(path) &&
        columns.indexOf(path) === columns.lastIndexOf(path) &&
        Number.isFinite(row[i + 1])
      )
        readings[path] = row[i + 1];
    });
    if (Object.keys(readings).length) rows.set(time, { time, readings });
  }
  return [...rows.values()].sort((a, b) => a.time - b.time);
}
