export const energySampleInterval = 60000;
export interface EnergySample {
  time: number;
  value: number;
}

export async function readEnergyHistory(
  vessel: string,
  path: string,
  end: number,
  signal: AbortSignal,
): Promise<EnergySample[]> {
  const start = end - 86400000;
  const query = new URLSearchParams({
    context: vessel,
    paths: path + ':last',
    resolution: String(energySampleInterval / 1000),
    from: new Date(start).toISOString(),
    to: new Date(end).toISOString(),
  });
  const response = await fetch('/signalk/v2/api/history/values?' + query, {
    signal,
  });
  if (!response.ok) throw Error('Signal K energy history unavailable');
  const result = await response.json();
  if (
    ![vessel, 'vessels.self'].includes(result?.context) ||
    !Array.isArray(result.values) ||
    !Array.isArray(result.data)
  )
    throw Error('Invalid energy history response');
  const column = result.values.findIndex(
    (entry: { path?: string } | null) => entry?.path === path,
  );
  if (column < 0) return [];
  const readings = new Map<number, number>();
  for (const row of result.data) {
    if (!Array.isArray(row) || row.length !== result.values.length + 1)
      continue;
    const time = Date.parse(row[0]),
      value = row[column + 1];
    if (time >= start && time <= end && Number.isFinite(value))
      readings.set(time, value);
  }
  return [...readings]
    .sort(([a], [b]) => a - b)
    .map(([time, value]) => ({ time, value }));
}
