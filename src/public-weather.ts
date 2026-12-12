import type { Field, Grid, Layer, Manifest } from './weather';
import type { Point } from './traffic';
import { openDB } from 'idb';

const side = 7,
  step = 0.25,
  hour = 3600000;
const atmosphere = {
  wind: 'wind_speed_10m',
  gust: 'wind_gusts_10m',
  precip: 'precipitation',
  pressure: 'pressure_msl',
};
const ocean = {
  wave: 'wave_height',
  wavePeriod: 'wave_period',
  waveDirection: 'wave_direction',
  swell: 'swell_wave_height',
  swellPeriod: 'swell_wave_period',
  swellDirection: 'swell_wave_direction',
  current: 'ocean_current_velocity',
  sst: 'sea_surface_temperature',
};
type Row = {
  hourly: Record<string, (number | null)[]>;
  hourly_units: Record<string, string>;
};
export function region([lon, lat]: Point): Point {
  return [
    Math.round(lon * 4) / 4,
    Math.max(-84, Math.min(84, Math.round(lat * 4) / 4)),
  ];
}
function normal(lon: number) {
  return ((lon + 540) % 360) - 180;
}
export function forecastRequest(point: Point, marine: boolean) {
  const [x, y] = region(point);
  const url = new URL(
    marine
      ? 'https://marine-api.open-meteo.com/v1/marine'
      : 'https://api.open-meteo.com/v1/forecast',
  );
  const vars = marine
    ? Object.values(ocean)
    : [...Object.values(atmosphere), 'wind_direction_10m'];
  const cells = Array.from({ length: side * side }, (_, i) => [
    normal(x + ((i % side) - 3) * step),
    y + (3 - Math.floor(i / side)) * step,
  ]);
  url.search = new URLSearchParams({
    latitude: cells.map((c) => c[1]).join(','),
    longitude: cells.map((c) => c[0]).join(','),
    hourly: [...vars, ...(marine ? ['ocean_current_direction'] : [])].join(','),
    forecast_hours: '73',
    timeformat: 'unixtime',
    ...(marine
      ? { cell_selection: 'nearest' }
      : {
          wind_speed_unit: 'kn',
          models: 'gfs_global',
          cell_selection: 'nearest',
        }),
  }).toString();
  return url;
}
function speedFactor(unit: string) {
  return (
    { kn: 1, knots: 1, 'km/h': 1 / 1.852, 'm/s': 3.6 / 1.852 } as Record<
      string,
      number
    >
  )[unit];
}
export function decodeWeather(
  rows: Row[],
  point: Point,
  marine: boolean,
): Manifest['layers'] {
  const times = rows[0]?.hourly?.time;
  if (
    rows.length !== side * side ||
    !times?.length ||
    times.some(
      (t, i) =>
        !Number.isFinite(t) || (i && Number(t) - Number(times[i - 1]) !== 3600),
    ) ||
    rows.some(
      (r) =>
        !r.hourly_units ||
        r.hourly?.time?.length !== times.length ||
        r.hourly.time.some((t, i) => t !== times[i]),
    )
  )
    throw Error('Invalid forecast times');
  const [x, y] = region(point),
    span = 3 * step;
  const layers: Manifest['layers'] = {};
  for (const [key, name] of Object.entries(marine ? ocean : atmosphere)) {
    const field = key as Field;
    const direction =
      field === 'current'
        ? 'ocean_current_direction'
        : field === 'wind'
          ? 'wind_direction_10m'
          : null;
    const frames: Layer['frames'] = times.map((time, i) => {
      const grid: Grid = { values: [], ...(direction ? { north: [] } : {}) };
      for (const { hourly, hourly_units: units } of rows) {
        const value = hourly[name]?.[i];
        const factor =
          direction || field === 'gust' ? speedFactor(units[name]) : 1;
        const speed =
          value != null && Number.isFinite(value) && factor
            ? value * factor
            : null;
        if (!direction) {
          grid.values.push(speed);
          continue;
        }
        const angle = hourly[direction]?.[i];
        if (
          speed === null ||
          (speed !== 0 && (angle == null || !Number.isFinite(angle)))
        ) {
          grid.values.push(null);
          grid.north!.push(null);
          continue;
        }
        const radians =
          (((angle ?? 0) + (field === 'wind' ? 180 : 0)) * Math.PI) / 180;
        grid.values.push(speed * Math.sin(radians));
        grid.north!.push(speed * Math.cos(radians));
      }
      return {
        valid: new Date(Number(time) * 1000).toISOString(),
        url: 'open-meteo:' + x + ',' + y + '/' + field + '/' + time,
        grid,
      };
    });
    if (frames.some((f) => f.grid!.values.some((v) => v !== null)))
      layers[field] = {
        bounds: [x - span, y - span, x + span, y + span],
        width: side,
        height: side,
        frames,
      };
  }
  return layers;
}
export const publicCredit =
  'Open-Meteo · NOAA GFS · Copernicus Marine / DWD / ECMWF';
let recent: Manifest | undefined;
let retryAfter = 0;
export async function publicForecast(
  point: Point,
  signal: AbortSignal,
  force = false,
): Promise<Manifest> {
  const centre = region(point);
  const cache = await openDB('paloma-weather-region', 1, {
    upgrade(db) {
      db.createObjectStore('area');
    },
  }).catch(() => undefined);
  const last: Manifest | undefined =
    recent ?? (await cache?.get('area', 'latest').catch(() => undefined));
  const same = last?.centre?.every((n, i) => n === centre[i]);
  const age = Date.now() - (last?.retrieved ?? 0);
  if (
    !force &&
    same &&
    last &&
    age >= 0 &&
    age < (last.partial ? 15 * 60000 : 3 * hour)
  )
    return last;
  if (Date.now() < retryAfter) {
    if (last && same && age >= 0 && age < 24 * hour)
      return { ...last, cached: true };
    throw Error('Please wait before retrying');
  }
  const result = await Promise.allSettled(
    [false, true].map(async (marine) => {
      const response = await fetch(forecastRequest(point, marine), {
        signal: AbortSignal.any([signal, AbortSignal.timeout(14000)]),
        referrerPolicy: 'no-referrer',
      });
      if (!response.ok) throw Error('Weather provider unavailable');
      return decodeWeather(await response.json(), point, marine);
    }),
  );
  signal.throwIfAborted();
  const layers: Manifest['layers'] = {};
  for (const r of result)
    if (r.status === 'fulfilled') Object.assign(layers, r.value);
  if (!Object.keys(layers).length) {
    retryAfter = Date.now() + 60000;
    if (last && same && age >= 0 && age < 24 * hour)
      return { ...last, cached: true };
    throw Error('Open-Meteo unavailable');
  }
  const data: Manifest = {
    source: publicCredit,
    layers,
    centre,
    retrieved: Date.now(),
    maxAgeMinutes: 360,
    cached: false,
    partial: !layers.wind || !layers.wave,
  };
  for (const l of Object.values(layers)) l.retrieved = data.retrieved;
  retryAfter = 0;
  recent = data;
  await cache?.put('area', data, 'latest').catch(() => {});
  return data;
}
