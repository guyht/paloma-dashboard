import {
  observationLayer,
  weatherFrameUrl,
  type ObservationLayer,
} from './observations';
import { satelliteLayer, type SatelliteLayer } from './satellite';
import { forecastResponse } from './forecast-cache';
import { clearForecastOverLand, type WeatherCoast } from './weather-coast';
import { nearLongitude } from './navigation';
import type { Point } from './traffic';
const weatherClock = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'UTC',
});
export function weatherTime(timestamp?: string | number) {
  const time = typeof timestamp === 'number' ? timestamp : Date.parse(timestamp ?? '');
  return Number.isFinite(time) ? weatherClock.format(time) + ' UTC' : undefined;
}
export function forecastAge(run: string | undefined, now: number) {
  const minutes = Math.floor((now - Date.parse(run ?? '')) / 60000);
  if (!(minutes >= 0)) return;
  return (minutes < 60 ? minutes + ' min' : Math.floor(minutes / 60) + ' h') + ' old';
}
export const fields = {
  wind: 'kn',
  gust: 'kn',
  wave: 'm',
  swell: 'm',
  wavePeriod: 's',
  waveDirection: '°',
  swellPeriod: 's',
  swellDirection: '°',
  current: 'kn',
  pressure: 'hPa',
  precip: 'mm/h',
  radar: 'dBZ',
  temp: '°C',
  sst: '°C',
  cloud: '%',
} as const;
export type Field = keyof typeof fields;
export const fieldNames: Record<Field, string> = {
  wind: 'Wind',
  gust: 'Gusts',
  pressure: 'Pressure',
  temp: 'Air temperature',
  wave: 'Wave height',
  wavePeriod: 'Wave period',
  waveDirection: 'Wave direction',
  swell: 'Swell height',
  swellPeriod: 'Swell period',
  swellDirection: 'Swell direction',
  current: 'Current',
  sst: 'Sea temperature',
  precip: 'Precipitation',
  radar: 'Weather radar',
  cloud: 'Cloud cover',
};
export interface WeatherDisplay {
  field: Field;
  satellite: boolean;
  satelliteOpacity: number;
  fieldOpacity: number;
  lightning: boolean;
  arrows: boolean;
  windFlow: boolean;
  isobars: boolean;
  route: boolean;
  waypoints: boolean;
  traffic: boolean;
}
export function weatherDisplay(field: Field): WeatherDisplay {
  return {
    field,
    satellite: false,
    satelliteOpacity: 0.8,
    fieldOpacity: 0.6,
    lightning: false,
    arrows: true,
    windFlow: true,
    isobars: false,
    route: true,
    waypoints: true,
    traffic: true,
  };
}
export interface Layer {
  retrieved?: number;
  origin?: { manifest: string; source: string; field: Field };
  bounds: [number, number, number, number];
  width: number;
  height: number;
  run?: string;
  maxAgeMinutes?: number;
  frames: { valid: string; url: string; grid?: Grid }[];
}
export interface Manifest {
  retrieved?: number;
  partial?: boolean;
  centre?: Point;
  spacing?: number;
  satellite?: SatelliteLayer;
  lightning?: ObservationLayer;
  source: string;
  maxAgeMinutes: number;
  cached: boolean;
  layers: Partial<Record<Field, Layer>>;
}
export interface Grid {
  cached?: boolean;
  values: (number | null)[];
  north?: (number | null)[];
}
export interface ChartImage {
  image: string;
  corners: [Point, Point, Point, Point];
}
export interface Overlay extends ChartImage {
  retrieved?: number;
  vectors?: Overlay['windFlow'];
  windFlow?: { layer: Layer; grid: Grid; isLand?: (point: Point) => boolean };
  picker?: { layer: Layer; grid: Grid };
  forecastCellDegrees?: [number, number];
  archivedSource?: string;
  cached?: boolean;
  run?: string;
  stale?: boolean;
  field: Field;
  valid: string;
  pressure?: ChartImage & { opacity: number };
  opacity: number;
}
export function forecastCellDegrees(layer: Layer): [number, number] {
  const [west, south, east, north] = layer.bounds;
  return [(east - west) / (layer.width - 1), (north - south) / (layer.height - 1)];
}
export async function loadManifest(signal: AbortSignal): Promise<Manifest> {
  const endpoint = new URL('weather/manifest.json', document.baseURI);
  const { response, cached, save } = await forecastResponse(
    endpoint.href,
    signal,
  );
  const raw = await response.json();
  if (raw.v !== 1 || !raw.layers || typeof raw.source !== 'string')
    throw Error('Invalid weather manifest');
  const layers: Manifest['layers'] = {};
  for (const key of Object.keys(fields) as Field[]) {
    const layer = raw.layers[key] as Layer | undefined;
    if (!layer) continue;
    const bounds = layer.bounds;
    if (
      !Array.isArray(bounds) ||
      bounds.length !== 4 ||
      !bounds.every(Number.isFinite) ||
      bounds[0] >= bounds[2] ||
      bounds[1] >= bounds[3] ||
      bounds[2] - bounds[0] > 360 ||
      Math.max(Math.abs(bounds[0]), Math.abs(bounds[2])) > 540 ||
      bounds[1] < -90 || bounds[3] > 90 ||
      ![layer.width, layer.height].every(
        (n) => Number.isInteger(n) && n >= 2 && n <= 512,
      ) ||
      !Array.isArray(layer.frames) ||
      !layer.frames.length
    )
      continue;
    const frames: Layer['frames'] = [];
    for (const frame of layer.frames) {
      if (
        typeof frame?.valid !== 'string' ||
        !Number.isFinite(Date.parse(frame.valid))
      )
        continue;
      const url = weatherFrameUrl(frame.url, endpoint);
      if (url) frames.push({ valid: frame.valid, url: url.href });
    }
    frames.sort((a, b) => Date.parse(a.valid) - Date.parse(b.valid));
    if (frames.length)
      layers[key] = {
        ...layer,
        frames,
        origin: { manifest: endpoint.href, source: raw.source, field: key },
      };
  }
  const lightning = observationLayer(raw.layers.lightning, endpoint);
  const satellite = satelliteLayer(raw.layers.satellite, endpoint);
  if (!satellite && !lightning && !Object.keys(layers).length)
    throw Error('No supported weather fields');
  await save?.(raw);
  return {
    source: raw.source,
    cached,
    lightning,
    satellite,
    maxAgeMinutes: raw.maxAgeMinutes,
    layers,
  };
}
export async function loadFrame(
  layer: Layer,
  index: number,
  signal: AbortSignal,
): Promise<Grid> {
  signal.throwIfAborted();
  const { url, valid: validTime, grid: embedded } = layer.frames[index];
  if (embedded) return embedded;
  const { response, cached, save } = await forecastResponse(
    url,
    signal,
    [layer.run, validTime].join('|'),
  );
  const grid = await response.json();
  const size = layer.width * layer.height;
  const valid = (a: unknown) =>
    Array.isArray(a) &&
    a.length === size &&
    a.every((n) => n === null || Number.isFinite(n));
  if (!valid(grid.values) || (grid.north !== undefined && !valid(grid.north)))
    throw Error('Invalid forecast grid');
  const time = Date.parse(validTime);
  const adjacent = (offset: number) =>
    Math.abs(Date.parse(layer.frames[index + offset]?.valid) - time) / 2 ||
    1800000;
  const { width, height, bounds, origin, run } = layer;
  let info;
  if (origin) {
    const base = { ...origin, valid: validTime, geometry: { width, height, bounds } };
    if (origin.field === 'radar') {
      const age = radarMaxAge(layer);
      if (age > 0) info = { ...base, from: time, until: time + age };
    } else if (run && Number.isFinite(Date.parse(run))) {
      info = {
        ...base, run,
        from: time - Math.min(5400000, adjacent(-1)),
        until: time + Math.min(5400000, adjacent(1)),
      };
    }
  }
  await save?.(grid, info);
  return { ...grid, cached };
}
export function intensity(grid: Grid, i: number) {
  const u = grid.values[i],
    v = grid.north?.[i];
  return u === null || v === null
    ? null
    : v === undefined
      ? u
      : Math.hypot(u, v);
}
export function cellAt(layer: Layer, p: Point) {
  const [w, s, e, n] = layer.bounds;
  const longitude = nearLongitude(p[0], (w + e) / 2);
  if (longitude < w || longitude > e || p[1] < s || p[1] > n) return null;
  const x = Math.round(((longitude - w) / (e - w)) * (layer.width - 1)),
    y = Math.round(((n - p[1]) / (n - s)) * (layer.height - 1));
  return y * layer.width + x;
}
export function sample(layer: Layer, grid: Grid, p: Point) {
  const index = cellAt(layer, p);
  return index === null ? null : intensity(grid, index);
}
export function pointDirection(
  layer: Layer,
  grid: Grid,
  point: Point,
  field: Field,
) {
  if (field !== 'wind' && field !== 'current') return null;
  const index = cellAt(layer, point);
  if (index === null) return null;
  const east = grid.values[index],
    north = grid.north?.[index];
  if (east == null || north == null || (east === 0 && north === 0)) return null;
  const toward = (Math.atan2(east, north) * 180) / Math.PI;
  return Math.round(toward + (field === 'wind' ? 180 : 0) + 360) % 360;
}
export function currentAlongCourse(
  layer: Layer,
  grid: Grid,
  p: Point,
  bearing: number,
) {
  const index = cellAt(layer, p);
  if (index === null) return null;
  const east = grid.values[index],
    north = grid.north?.[index];
  if (east == null || north == null) return null;
  const radians = (bearing * Math.PI) / 180;
  return east * Math.sin(radians) + north * Math.cos(radians);
}
export const limits: Record<Field, [number, number]> = {
  wind: [0, 45],
  gust: [0, 60],
  current: [0, 5],
  wave: [0, 5],
  swell: [0, 5],
  wavePeriod: [0, 20],
  swellPeriod: [0, 20],
  waveDirection: [0, 360],
  swellDirection: [0, 360],
  pressure: [980, 1040],
  precip: [0, 15],
  radar: [0, 60],
  cloud: [0, 100],
  temp: [0, 40],
  sst: [0, 35],
};
const magnitudeRamp = [
  [40, 77, 122],
  [59, 165, 164],
  [214, 217, 113],
  [233, 137, 85],
  [153, 68, 150],
];
const windRamp = [
  [40, 77, 122],
  [47, 127, 168],
  [37, 176, 166],
  [159, 212, 92],
  [242, 197, 61],
  [232, 112, 63],
  [176, 63, 160],
];
// Bearings wrap back to north at the right edge of the legend.
const directionRamp = [
  [55, 119, 177],
  [52, 164, 134],
  [228, 184, 87],
  [168, 89, 151],
  [55, 119, 177],
];
function compassDegrees(value: number) {
  return ((value % 360) + 360) % 360;
}
export function weatherNumber(value: number, unit: string) {
  return unit === '°'
    ? String(compassDegrees(Math.round(value)))
    : value.toFixed(1);
}
function fieldRamp(field: Field) {
  if (field === 'wind' || field === 'gust') return windRamp;
  return fields[field] === '°' ? directionRamp : magnitudeRamp;
}
function fieldAlpha(field: Field, value: number) {
  return field === 'wind' || field === 'gust' ? Math.min(1, Math.max(0, value / 10)) : 1;
}
function rampPosition(value: number, low: number, high: number, stops: number) {
  return Math.max(0, Math.min(1, (value - low) / (high - low))) * (stops - 1);
}
export function fieldColor(field: Field, value: number) {
  const [low, high] = limits[field];
  const ramp = fieldRamp(field);
  const position = rampPosition(fields[field] === '°' ? compassDegrees(value) : value, low, high, ramp.length);
  const start = Math.floor(position);
  const end = Math.min(start + 1, ramp.length - 1);
  return 'rgb(' + ramp[start].map((channel, i) =>
    Math.round(channel + (ramp[end][i] - channel) * (position - start))).join(',') + ')';
}
export function fieldGradient(field: Field) {
  const ramp = fieldRamp(field);
  const [low, high] = limits[field];
  return (
    'linear-gradient(to right,' +
    ramp
      .map((color, i) => {
        const value = low + i / (ramp.length - 1) * (high - low);
        return 'rgba(' + color.join(',') + ',' + fieldAlpha(field, value) + ')';
      })
      .join(',') +
    ')'
  );
}
export function scaleLabels(field: Field) {
  if (fields[field] === '°') return ['N', 'E', 'S', 'W', 'N'];
  const [low, high] = limits[field];
  return [low, (low + high) / 2, high];
}
export function fieldImage(
  layer: Layer,
  grid: Grid,
  field: Field,
  arrows = false,
  coast?: WeatherCoast,
): ChartImage {
  const canvas = document.createElement('canvas');
  canvas.width = layer.width;
  canvas.height = layer.height;
  const ctx = canvas.getContext('2d')!,
    pixels = ctx.createImageData(layer.width, layer.height);
  const [lo, hi] = limits[field];
  const ramp = fieldRamp(field);
  const angular = fields[field] === '°';
  for (let i = 0; i < grid.values.length; i++) {
    const v = intensity(grid, i);
    if (v === null) continue;
    const value = angular ? compassDegrees(v) : v;
    const t = rampPosition(value, lo, hi, ramp.length),
      a = Math.floor(t),
      b = Math.min(a + 1, ramp.length - 1);
    for (let k = 0; k < 3; k++)
      pixels.data[i * 4 + k] = ramp[a][k] + (ramp[b][k] - ramp[a][k]) * (t - a);
    pixels.data[i * 4 + 3] = 255 * fieldAlpha(field, value);
  }
  ctx.putImageData(pixels, 0, 0);
  const [w, s, e, n] = layer.bounds;
  const image = arrows && grid.north ? vectorImage(canvas, grid, field) : canvas;
  const masked = coast ? clearForecastOverLand(image, coast.mask(layer.bounds)) : image;
  return {
    image: masked.toDataURL(),
    corners: [
      [w, n],
      [e, n],
      [e, s],
      [w, s],
    ],
  };
}
export function coversForecastTime(layer: Layer, time: number) {
  return (
    time >= Date.parse(layer.frames[0].valid) &&
    time <= Date.parse(layer.frames.at(-1)!.valid)
  );
}

export function windForecastHours(layer: Layer | undefined, field: Field, reference: number) {
  if (!layer || (field !== 'wind' && field !== 'gust')) return 48;
  const frame = layer.frames.at(-1);
  if (!frame) return 48;
  return Math.max(48, Math.min(168, Math.floor((Date.parse(frame.valid) - reference) / 3600000)));
}

function radarMaxAge(layer: Layer) {
  const minutes = layer.maxAgeMinutes ?? 30;
  return Number.isFinite(minutes) && minutes > 0 ? minutes * 60000 : 0;
}

export function radarFrameIndex(layer: Layer, now: number) {
  const maxAge = radarMaxAge(layer);
  if (!Number.isFinite(maxAge) || maxAge <= 0) return -1;
  for (let i = layer.frames.length - 1; i >= 0; i--) {
    const age = now - Date.parse(layer.frames[i].valid);
    if (age >= 0) return age < maxAge ? i : -1;
  }
  return -1;
}

export function staleForecast(layer: Layer | undefined, defaultMinutes: number | undefined, now: number) {
  if (layer?.retrieved) return now - layer.retrieved > 6 * 3600000;
  if (!layer?.run) return false;
  const limit = typeof layer.maxAgeMinutes === 'number' && layer.maxAgeMinutes > 0
    && Number.isFinite(layer.maxAgeMinutes) ? layer.maxAgeMinutes : defaultMinutes;
  return typeof limit === 'number' && limit > 0 && now - Date.parse(layer.run) > limit * 60000;
}

export function forecastRunsDiffer(first?: string, second?: string): boolean {
  return !!first && !!second && Date.parse(first) !== Date.parse(second);
}

export function frameAt(layer: Layer, valid: string) {
  const time = Date.parse(valid);
  return layer.frames.findIndex((frame) => Date.parse(frame.valid) === time);
}

export function nearestFrame(layer: Layer, time: number) {
  return layer.frames.reduce(
    (best, f, i) =>
      Math.abs(Date.parse(f.valid) - time) <
      Math.abs(Date.parse(layer.frames[best].valid) - time)
        ? i
        : best,
    0,
  );
}

function vectorImage(field: HTMLCanvasElement, grid: Grid, kind: Field): HTMLCanvasElement {
  const image = document.createElement('canvas');
  image.width = 768;
  image.height = Math.max(
    96,
    Math.min(1024, Math.round((768 * field.height) / field.width)),
  );
  const ctx = image.getContext('2d')!;
  ctx.drawImage(field, 0, 0, image.width, image.height);
  ctx.lineWidth = 2;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const maximum = limits[kind][1];
  for (let y = 24; y < image.height; y += 48) {
    for (let x = 24; x < image.width; x += 48) {
      const col = Math.floor((x / image.width) * field.width);
      const row = Math.floor((y / image.height) * field.height);
      const index = row * field.width + col;
      const east = grid.values[index],
        north = grid.north![index];
      if (east === null || north === null) continue;
      const speed = Math.hypot(east, north);
      if (speed < 0.01) continue;
      const width = 1.25 + Math.min(speed / maximum, 1) * 1.75;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(Math.atan2(-north, east));
      ctx.beginPath();
      ctx.moveTo(-9, 0);
      ctx.lineTo(9, 0);
      ctx.lineTo(4, -4);
      ctx.moveTo(9, 0);
      ctx.lineTo(4, 4);
      ctx.strokeStyle = '#f0faf7';
      ctx.lineWidth = width + 2;
      ctx.stroke();
      ctx.strokeStyle = fieldColor(kind, speed);
      ctx.lineWidth = width;
      ctx.stroke();
      ctx.restore();
    }
  }
  return image;
}
