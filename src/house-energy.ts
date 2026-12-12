const hour = 3600000;
const day = 24 * hour;
const minimumCoverage = 0.9;
export const solarPath = 'electrical.venus.totalPanelPower';
export const dcPath = 'electrical.venus.dcPower';
export const inverterPath = 'electrical.inverters.house.power';
export const energyPaths = [
  solarPath,
  dcPath,
  inverterPath,
  'electrical.batteries.house.capacity.stateOfCharge',
  'electrical.batteries.house.voltage',
  'environment.inside.temperature',
  'environment.outside.temperature',
  'environment.water.temperature',
  'environment.inside.relativeHumidity',
  'environment.outside.relativeHumidity',
  'environment.inside.humidity',
  'environment.outside.humidity',
];
export type EnergyRow = { time: number; readings: Record<string, number> };

export function houseLoad(dc?: number, inverter?: number) {
  if (
    dc === undefined ||
    dc < 0 ||
    inverter === undefined ||
    !Number.isFinite(dc + inverter)
  )
    return;
  return dc + Math.max(0, -inverter);
}

export function panamaMidnight(time: number) {
  return Math.floor((time - 5 * hour) / day) * day + 5 * hour;
}

export async function loadEnergy(
  vessel: string,
  now: number,
  signal: AbortSignal,
  daysBack=7,
) {
  const start = panamaMidnight(now) - daysBack * day;
  const query = new URLSearchParams({
    context: vessel,
    resolution: '300',
    paths: energyPaths.map((path) => path + ':average').join(','),
    from: new Date(start).toISOString(),
    to: new Date(now).toISOString(),
  });
  const response = await fetch('/signalk/v2/api/history/values?' + query, {
    signal,
  });
  if (!response.ok) throw Error('History unavailable');
  const { context, values, data } = await response.json();
  if (
    ![vessel, 'vessels.self'].includes(context) ||
    !Array.isArray(values) ||
    !Array.isArray(data)
  )
    throw Error('Invalid energy history');
  const rows = new Map<number, EnergyRow>();
  const columns = values.map((column) => column?.path);
  for (const row of data) {
    if (!Array.isArray(row) || row.length !== columns.length + 1) continue;
    const time = Date.parse(row[0]);
    if (!(time >= start && time <= now)) continue;
    const readings: Record<string, number> = {};
    columns.forEach((path, i) => {
      if (
        energyPaths.includes(path) &&
        columns.indexOf(path) === columns.lastIndexOf(path) &&
        Number.isFinite(row[i + 1])
      )
        readings[path] = row[i + 1];
    });
    if (Object.keys(readings).length) rows.set(time, { time, readings });
  }
  return [...rows.values()].sort((a, b) => a.time - b.time);
}

export function analyseEnergy(
  rows: EnergyRow[],
  now: number,
  interval: number,
) {
  const today = panamaMidnight(now);
  const elapsed = now - today;
  const label = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Panama',
    month: 'short',
    day: 'numeric',
  });
  const days = Array.from({ length: 8 }, (_, index) => {
    const start = today - (7 - index) * day;
    const end = Math.min(now, start + day);
    let sunlight = 0,
      remaining = 0,
      solarTime = 0,
      remainingTime = 0;
    let daytime = 0,
      night = 0,
      dayTime = 0,
      nightTime = 0;
    for (const [i, row] of rows.entries()) {
      const from = Math.max(start, row.time);
      const to = Math.min(end, row.time + interval, rows[i + 1]?.time ?? end);
      if (to <= from) continue;
      const solar = row.readings[solarPath];
      if (Number.isFinite(solar) && solar >= 0) {
        const later = Math.max(0, to - Math.max(from, start + elapsed));
        sunlight += solar * (to - from);
        solarTime += to - from;
        remaining += solar * later;
        remainingTime += later;
      }
      const load = houseLoad(row.readings[dcPath], row.readings[inverterPath]);
      if (load === undefined) continue;
      const light = Math.max(
        0,
        Math.min(to, start + 23 * hour) - Math.max(from, start + 7 * hour),
      );
      dayTime += light;
      nightTime += to - from - light;
      daytime += load * light;
      night += load * (to - from - light);
    }
    const kWh = 1000 * hour;
    const complete =
      dayTime >= 16 * hour * minimumCoverage &&
      nightTime >= 8 * hour * minimumCoverage;
    return {
      label: label.format(start),
      complete,
      coverage: (dayTime + nightTime) / day,
      production: solarTime ? sunlight / kWh : undefined,
      consumption: dayTime + nightTime ? (daytime + night) / kWh : undefined,
      daytime: dayTime ? daytime / kWh : undefined,
      night: nightTime ? night / kWh : undefined,
      partial: !complete || solarTime < minimumCoverage * day || index === 7,
      solarTime,
      remaining:
        solarTime >= minimumCoverage * day &&
        remainingTime >= minimumCoverage * (day - elapsed)
          ? remaining / kWh
          : undefined,
    };
  });
  const past = days.slice(0, 7);
  const complete = past.filter((d) => d.complete);
  const mean = (key: 'daytime' | 'night' | 'consumption') =>
    complete.length
      ? complete.reduce((sum, d) => sum + d[key]!, 0) / complete.length
      : undefined;
  const average = {
    daytime: mean('daytime'),
    night: mean('night'),
    consumption: mean('consumption'),
  };
  const remaining = past.flatMap((d) =>
    d.remaining === undefined ? [] : [d.remaining],
  );
  const current = days[7];
  const predicted =
    current.production !== undefined &&
    current.solarTime >= elapsed * minimumCoverage &&
    remaining.length
      ? current.production +
        remaining.reduce((a, b) => a + b, 0) / remaining.length
      : undefined;
  const balance =
    predicted !== undefined && average.consumption !== undefined
      ? predicted - average.consumption
      : undefined;
  return {
    days: days.slice(1),
    yesterday: days[6],
    average,
    predicted,
    balance,
    count: complete.length,
    peak: Math.max(
      1,
      ...days.flatMap((d) => [d.production ?? 0, d.consumption ?? 0]),
    ),
  };
}

type Reading = { path: string; time: number; value: unknown };
export function solarPower(readings: Reading[], now: number) {
  const controllers = new Map<string, number>();
  for (const { path, value, time } of readings) {
    if (
      time > now + 2000 ||
      now - time >= 10000 ||
      typeof value !== 'number' ||
      !Number.isFinite(value) ||
      value < 0
    )
      continue;
    if (path === solarPath) return value;
    const match = /^electrical\.solar\.([^.]+)\.(power|panelPower)$/.exec(path);
    if (match && (match[2] === 'power' || !controllers.has(match[1])))
      controllers.set(match[1], value);
  }
  if (controllers.size)
    return [...controllers.values()].reduce((a, b) => a + b, 0);
}

export function solarYield(readings: Reading[], now: number) {
  const yields = readings.filter((r) =>
    /^electrical\.solar\.[^.]+\.yieldToday$/.test(r.path),
  );
  if (!yields.length) return;
  let total = 0;
  for (const { value, time } of yields) {
    if (
      time < panamaMidnight(now) ||
      time > now + 2000 ||
      now - time > 300000 ||
      typeof value !== 'number' ||
      !Number.isFinite(value) ||
      value < 0
    )
      return;
    total += value;
  }
  return total / 3600000;
}
