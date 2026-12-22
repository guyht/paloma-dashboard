import { boatCycle } from './forecast-schedule';
import { sampleVector } from './weather-vector';
import { decodeBoatGrid } from './boat-current';
import {
  observationLayer,
  weatherFrameUrl,
  type ObservationLayer,
} from './observations';
import { satelliteLayer, type SatelliteLayer } from './satellite';
import { forecastNetwork, forecastResponse, primedGrid, rememberGrid, saveForecast, storedGrid, visitGrid, warmKey } from './forecast-cache';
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
export function forecastAge(run: string | number | undefined, now: number) {
  const time = typeof run === 'number' ? run : Date.parse(run ?? '');
  const minutes = Math.floor((now - time) / 60000);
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
    fieldOpacity: 0.85,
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
  cadenceMinutes?: number;
  retrieved?: number;
  origin?: { manifest: string; source: string; field: Field; modified?: string; cycle?: number };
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
  currentEncoding?: 'toward-kn';
  cached?: boolean;
  values: (number | null)[];
  north?: (number | null)[];
}
export interface ChartImage {
  image: string | HTMLCanvasElement;
  corners: [Point, Point, Point, Point];
}
export interface Overlay extends ChartImage {
  retrieved?: number;
  vectors?: Overlay['windFlow'];
  windFlow?: { layer: Layer; grid: Grid; isLand?: (point: Point) => boolean };
  picker?: { isLand?: (point: Point) => boolean; layer: Layer; grid: Grid; period?: Grid; origin?: Grid };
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

// Ignore changes to the index timestamp only for immutable boat cycles.
function publicationIdentity(key: string, value: unknown) {
  if (key === 'origin' && (value as Layer['origin'])?.cycle !== undefined)
    return { ...value as Layer['origin'], modified: undefined };
  return value;
}
export function samePublication(current: Manifest | undefined, next: Manifest) {
  if (current === next) return true;
  return !!current && !current.retrieved && !next.retrieved &&
    Object.values(next.layers).every(layer => layer.origin?.field === 'radar' ||
      (typeof layer.run === 'string' && Number.isFinite(Date.parse(layer.run)))) &&
    JSON.stringify(current, publicationIdentity) === JSON.stringify(next, publicationIdentity);
}

// Observation scans can roll independently of the model. Keep the layer
// identity that owns particles and loaded grids when only scans changed.
export function refreshPublication(current: Manifest | undefined, next: Manifest): Manifest {
  if (!current || current === next || current.retrieved || next.retrieved ||
      current.cached !== next.cached || current.source !== next.source) return next;
  if (samePublication(current, next)) return current;
  const layers = { ...next.layers };
  for (const field of Object.keys(layers) as Field[]) {
    const old = current.layers[field], layer = layers[field];
    if (!old || !layer || field === 'radar' || typeof layer.run !== 'string' ||
        !Number.isFinite(Date.parse(layer.run)) || old.run !== layer.run) continue;
    // A corrected model may keep both the run ID and the grid URLs.
    // Include the publisher's Last-Modified in the cache identity.
    if (JSON.stringify(old, publicationIdentity) === JSON.stringify(layer, publicationIdentity)) layers[field] = old;
  }
  return { ...next, layers };
}

// Only foreground reads update the offline manifest, in request order.
let manifestRequest = 0;
let lastSavedRequest = 0;
const manifestTags = new WeakMap<Layer, string>();
const publishWarm = new WeakMap<Manifest, () => Promise<void>>();
export function saveWarmManifest(feed: Manifest) {
  const publish = publishWarm.get(feed);
  publishWarm.delete(feed);
  return publish?.();
}
export async function loadManifest(signal: AbortSignal, speculative = false): Promise<Manifest> {
  const request = ++manifestRequest;
  const endpoint = new URL('weather/manifest.json', document.baseURI);
  if (speculative && endpoint.origin !== location.origin) throw Error('Expected local weather feed');
  const { response, cached } = await forecastResponse(endpoint.href, signal, undefined, speculative);
  const { raw, feed } = await parseManifest(endpoint, response, cached);
  async function publish() {
    if (cached || (!speculative && signal.aborted) || request <= lastSavedRequest) return;
    lastSavedRequest = request;
    await saveForecast(endpoint.href, raw, undefined, response.headers);
  }
  if (!speculative) await publish();
  // A background poll must not move the offline index to a half-loaded run.
  else if (feed.layers.wind?.origin?.cycle !== undefined) publishWarm.set(feed, publish);
  return feed;
}

async function parseManifest(endpoint: URL, response: Response, cached: boolean) {
  if (response.headers.get('content-type')?.includes('text/html'))
    throw Error('Expected a forecast manifest, received HTML');
  const modified = response.headers.get('Last-Modified') ?? undefined;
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
        origin: { manifest: endpoint.href, source: raw.source, field: key, modified,
          cycle: boatCycle(raw.source, key, { ...layer, frames }, endpoint) },
      };
  }
  const lightning = observationLayer(raw.layers.lightning, endpoint);
  const satellite = satelliteLayer(raw.layers.satellite, endpoint);
  if (!satellite && !lightning && !Object.keys(layers).length)
    throw Error('No supported weather fields');
  // Only a single entity tag can validate this manifest, never '*' or a list.
  const tag = response.headers.get('ETag');
  if (tag && /^(?:W\/)?"[^"\s]*"$/.test(tag))
    for (const layer of Object.values(layers)) if (layer) manifestTags.set(layer, tag);
  const feed: Manifest = {
    source: raw.source,
    cached,
    lightning,
    satellite,
    maxAgeMinutes: raw.maxAgeMinutes,
    layers,
  };
  return { raw, feed };
}

async function confirmFrame(layer: Layer, index: number, signal: AbortSignal, speculative: boolean) {
  const origin = layer.origin;
  const endpoint = new URL('weather/manifest.json', document.baseURI);
  if (!origin || endpoint.origin !== location.origin || endpoint.href !== origin.manifest)
    throw Error('Expected local weather feed');
  const headers = new Headers();
  const tag = manifestTags.get(layer);
  if (tag) headers.set('If-None-Match', tag);
  const response = await forecastNetwork(endpoint.href, signal, speculative, headers);
  signal.throwIfAborted();
  if (tag && response.status === 304) return;
  if (!response.ok) throw Error('Forecast confirmation failed');
  const { feed } = await parseManifest(endpoint, response, false);
  const current = feed.layers[origin.field];
  const frame = layer.frames[index];
  if (!current || feed.source !== origin.source || current.run !== layer.run ||
      current.width !== layer.width || current.height !== layer.height ||
      !current.bounds.every((bound, i) => bound === layer.bounds[i]) ||
      !current.frames.some(f => f.valid === frame.valid && f.url === frame.url))
    throw Error('Forecast manifest changed');
}

function publicationTime(value: string | null | undefined) {
  if (!value) return NaN;
  const time = Date.parse(value);
  // Date.parse also accepts non-HTTP dates such as "1".
  return new Date(time).toUTCString() === value ? time : NaN;
}

function validateGrid(layer: Layer, grid: Grid, cached: boolean): Grid {
  const size = layer.width * layer.height;
  const valid = (a: unknown) =>
    Array.isArray(a) && a.length === size && a.every((n) => n === null || Number.isFinite(n));
  if (!valid(grid.values) || (grid.north !== undefined && !valid(grid.north)))
    throw Error('Invalid forecast grid');
  return decodeBoatGrid(layer.origin, {
    values: grid.values, ...(grid.north && { north: grid.north }), cached,
    ...(grid.currentEncoding === 'toward-kn' && { currentEncoding: grid.currentEncoding }),
  });
}

// Opt in only the Weather panel's layers. Other readers (e.g. anchor watch
// and route scans) retain their own network-first freshness policy.
const panelLayers = new WeakSet<Layer>();
export function enableFrameReuse(feed: Manifest) {
  // Only immutable, run-specific frames can be reused with a cached index.
  if (feed.retrieved) return;
  for (const layer of Object.values(feed.layers))
    if (layer && (!feed.cached || layer.origin?.cycle !== undefined)) panelLayers.add(layer);
}

export function readyFrame(layer: Layer, index: number) {
  if (!panelLayers.has(layer)) return;
  const key = warmKey(layer, index);
  const grid = key && primedGrid(key);
  if (!grid) return;
  void visitGrid(layer, index, grid, frameInfo(layer, index));
  return grid;
}

type Flight = {
  controller: AbortController;
  consumers: number;
  promise: Promise<Grid>;
  speculative: boolean;
};
const pending = new Map<string, Flight>();

// Visible clients (including the outlook and point readings) may need the
// same grid. A superseded scrub must not cancel another consumer's request.
async function sharedGrid(layer: Layer, index: number, key: string, signal: AbortSignal, speculative: boolean) {
  signal.throwIfAborted();
  const ready = primedGrid(key);
  if (ready) return ready;
  let flight = pending.get(key);
  if (!flight) {
    const controller = new AbortController();
    const promise = readGrid(layer, index, controller.signal, key, speculative);
    flight = { controller, promise, consumers: 0, speculative };
    pending.set(key, flight);
  }
  flight.consumers++;
  const current = flight;
  function release() {
    if (--current.consumers === 0) {
      pending.delete(key);
      current.controller.abort();
    }
  }
  signal.addEventListener('abort', release, { once: true });
  try {
    const grid = await flight.promise;
    signal.throwIfAborted();
    return grid;
  } catch (error) {
    // Speculation has no offline fallback. Give an explicit request its
    // normal network/visited-frame retry if the background download failed.
    if (speculative || !flight.speculative || signal.aborted) throw error;
    return readGrid(layer, index, signal, key, false);
  } finally {
    if (!signal.aborted) {
      signal.removeEventListener('abort', release);
      release();
    }
  }
}

async function readGrid(layer: Layer, index: number, signal: AbortSignal, key?: string, speculative = false) {
  if (key) {
    const stored = await storedGrid(key);
    signal.throwIfAborted();
    if (stored) {
      try {
        const grid = validateGrid(layer, stored, true);
        void rememberGrid(key, grid);
        return grid;
      } catch { /* Ignore damaged entries and try the feed. */ }
    }
  }
  const { response, cached } = await forecastResponse(layer.frames[index].url, signal, { layer, index }, speculative);
  // The publisher can replace a file before publishing the next manifest.
  // Grids contain no run ID, so never assign that newer file to the old run.
  const modified = publicationTime(response.headers.get('Last-Modified'));
  const published = publicationTime(layer.origin?.modified);
  if (modified > published) throw Error('Forecast frame newer than manifest');
  const grid = validateGrid(layer, await response.json(), cached);
  signal.throwIfAborted();
  // Timestamps have only second precision. If either is missing/invalid or
  // they tie, recheck the binding after the entire download, before reuse.
  if (!cached && layer.origin && layer.origin.field !== 'radar' && !(modified < published)) {
    await confirmFrame(layer, index, signal, speculative);
    signal.throwIfAborted();
  }
  if (key && !cached) {
    const saved = rememberGrid(key, grid);
    if (speculative) await saved;
  }
  return grid;
}

export async function primeFrame(layer: Layer, index: number, signal: AbortSignal) {
  const key = warmKey(layer, index);
  if (key) await sharedGrid(layer, index, key, signal, true);
  signal.throwIfAborted();
}

export async function loadFrame(layer: Layer, index: number, signal: AbortSignal): Promise<Grid> {
  signal.throwIfAborted();
  const embedded = layer.frames[index].grid;
  if (embedded) return embedded;
  const key = panelLayers.has(layer) ? warmKey(layer, index) : undefined;
  const grid = key ? await sharedGrid(layer, index, key, signal, false) : await readGrid(layer, index, signal);
  signal.throwIfAborted();
  if (!grid.cached || key && primedGrid(key) === grid) {
    const saved = visitGrid(layer, index, grid, frameInfo(layer, index));
    if (!key) await saved;
  }
  return grid;
}

function frameInfo(layer: Layer, index: number) {
  const validTime = layer.frames[index].valid;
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
  return info;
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
  current: [0, 3.2],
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
// Equal visual intervals, unequal physical intervals. Give the first knot
// and the most common sailing conditions room on a phone-sized legend.
const flowRamp = [
  [43, 56, 136], [14, 103, 144], [12, 143, 58], [115, 150, 34],
  [192, 138, 33], [147, 40, 70], [148, 9, 114], [99, 41, 147],
  [47, 123, 150], [121, 170, 166], [219, 226, 225],
];
const windRamp = [
  ...flowRamp.slice(0, 5), [211, 91, 27], [180, 36, 51], [151, 17, 95],
  [112, 25, 139], [75, 37, 126], [43, 19, 76],
];
const gustRamp = [...windRamp, [96, 78, 140], [209, 181, 231]];
const windStops = [0, 5, 10, 12.5, 15, 17.5, 20, 25, 30, 35, 45];
const seaStops = [0, .25, .5, .75, 1, 1.5, 2, 2.5, 3, 4, 5];
const fieldStops: Partial<Record<Field, number[]>> = {
  current: [0, .2, .4, .6, .8, 1.1, 1.6, 1.8, 2, 2.6, 3.2],
  wind: windStops,
  gust: [...windStops, 50, 60],
  wave: seaStops,
  swell: seaStops,
  precip: [0, .1, .5, 2, 5, 15],
};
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
  if (field === 'current') return flowRamp;
  if (field === 'precip') return [[55,137,247],[29,115,243],[14,193,156],[251,216,44],[235,76,35],[170,24,121]];
  if (field === 'wind' || field === 'wave' || field === 'swell') return windRamp;
  if (field === 'gust') return gustRamp;
  return fields[field] === '°' ? directionRamp : magnitudeRamp;
}
function fieldAlpha(field: Field, value: number) {
  if (field === 'precip') return value <= 0 ? 0 : Math.min(1,.64 + value*.36);
  return field === 'wind' || field === 'gust' ? Math.min(1, Math.max(0, value / 10)) : 1;
}
function rampPosition(value: number, low: number, high: number, count: number, field: Field) {
  const stops = fieldStops[field];
  if (!stops) return Math.max(0, Math.min(1, (value - low) / (high - low))) * (count - 1);
  if (value <= stops[0]) return 0;
  for (let i = 1; i < stops.length; i++) {
    if (value <= stops[i]) return i - 1 + (value - stops[i - 1]) / (stops[i] - stops[i - 1]);
  }
  return stops.length - 1;
}
export function fieldColor(field: Field, value: number) {
  const [low, high] = limits[field];
  const ramp = fieldRamp(field);
  const position = rampPosition(fields[field] === '°' ? compassDegrees(value) : value, low, high, ramp.length,field);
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
        const value = fieldStops[field]?.[i] ?? low + i / (ramp.length - 1) * (high - low);
        return 'rgba(' + color.join(',') + ',' + fieldAlpha(field, value) + ')';
      })
      .join(',') +
    ')'
  );
}
export function scaleLabels(field: Field) {
  const stops = fieldStops[field];
  if (stops) return stops.filter((_, i) => stops.length <= 6 || i % 2 === 0);
  if (fields[field] === '°') return ['N', 'E', 'S', 'W', 'N'];
  const [low, high] = limits[field];
  return [low, (low + high) / 2, high];
}
// The map stretches the low-res texture using bilinear filtering, otherwise
// leaking a neighbouring shower into points whose nearest sample is dry.
function rainImage(input:HTMLCanvasElement, grid:Grid) {
  const out=document.createElement('canvas');
  const nx=input.width-1, ny=input.height-1;
  const step=Math.max(2,Math.min(32,2*Math.floor(512/Math.max(nx,ny))));
  out.width=nx*step; out.height=ny*step;
  const ctx=out.getContext('2d')!;
  ctx.drawImage(input,.5,.5,nx,ny,0,0,out.width,out.height);
  grid.values.forEach((value,i)=>{
    if(value!==null && value>0) return;
    ctx.clearRect((i%input.width-.5)*step,(Math.floor(i/input.width)-.5)*step,step,step);
  });
  return out;
}
// A reverse scrub should not have to re-mask and PNG-encode every frame.
// Keep only small boat rasters, not public packs, radar or archived layers.
type ForecastCanvas = { cells: HTMLCanvasElement; surface: HTMLCanvasElement };
const rasters = new Map<Grid, { layer: Layer; field: Field; coast?: WeatherCoast; result: ChartImage }>();
export function fieldImage(
  layer: Layer, grid: Grid, field: Field, arrows?: boolean, coast?: WeatherCoast,
): ChartImage & { image: string };
export function fieldImage(
  layer: Layer, grid: Grid, field: Field, arrows: boolean, coast: WeatherCoast | undefined, live: ForecastCanvas | undefined,
): ChartImage;
export function fieldImage(
  layer: Layer,
  grid: Grid,
  field: Field,
  arrows = false,
  coast?: WeatherCoast,
  live?: ForecastCanvas,
): ChartImage {
  const reusable = !live && !arrows && layer.origin && !layer.retrieved && field !== 'radar' && grid.values.length <= 4096;
  const hit = reusable && rasters.get(grid);
  if (hit && hit.layer === layer && hit.field === field && hit.coast === coast) return hit.result;
  const canvas = live?.cells ?? document.createElement('canvas');
  // Interpolate current components before applying the nonlinear palette.
  // Blending cell colours instead hides eddies where opposing flows cancel.
  const currents = field === 'current' && grid.north && !arrows;
  const scale = Math.max(1, Math.min(live ? 6 : 16, Math.floor((live ? 192 : 512) / Math.max(layer.width, layer.height))));
  const width = currents ? (layer.width - 1) * scale : layer.width;
  const height = currents ? (layer.height - 1) * scale : layer.height;
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
  const ctx = canvas.getContext('2d')!,
    pixels = ctx.createImageData(width, height);
  const [lo, hi] = limits[field];
  const ramp = fieldRamp(field);
  const angular = fields[field] === '°';
  const vector = { x: 0, y: 0 };
  for (let i = 0; i < width * height; i++) {
    let v;
    if (currents) {
      const x = (i % width + .5) / scale;
      const y = (Math.floor(i / width) + .5) / scale;
      if (!sampleVector(grid.values, grid.north!, layer.width, x, y, vector, true)) continue;
      v = Math.hypot(vector.x, vector.y);
    } else v = intensity(grid, i);
    if (v === null) continue;
    const value = angular ? compassDegrees(v) : v;
    const t = rampPosition(value, lo, hi, ramp.length,field),
      a = Math.floor(t),
      b = Math.min(a + 1, ramp.length - 1);
    for (let k = 0; k < 3; k++)
      pixels.data[i * 4 + k] = ramp[a][k] + (ramp[b][k] - ramp[a][k]) * (t - a);
    pixels.data[i * 4 + 3] = 255 * fieldAlpha(field, value);
  }
  ctx.putImageData(pixels, 0, 0);
  const [w, s, e, n] = layer.bounds;
  const image = field==='precip' ? rainImage(canvas,grid) : arrows && grid.north ? vectorImage(canvas, grid, field) : canvas;
  const mask = coast && field !== 'precip' && field !== 'pressure' ? coast.mask(layer.bounds) : undefined;
  let masked = image;
  if (live) {
    masked = live.surface;
    const width = mask?.canvas.width ?? 768;
    const height = mask?.canvas.height ?? 768;
    if (masked.width !== width) masked.width = width;
    if (masked.height !== height) masked.height = height;
    const paint = masked.getContext('2d')!;
    paint.globalCompositeOperation = 'copy';
    // Grid bounds describe sample centres. Trim the outer half texels so
    // the same coordinates drive colour, nearest-cell probes and motion.
    const nx = layer.width - 1, ny = layer.height - 1;
    if (currents) paint.drawImage(image, 0, 0, width, height);
    else paint.drawImage(image, .5, .5, nx, ny, 0, 0, width, height);
    // Bilinear upscaling otherwise fills missing cells from their neighbours.
    const dx = width / nx, dy = height / ny;
    for (let i = 0; i < grid.values.length; i++) {
      if (grid.values[i] == null || grid.north?.[i] === null)
        paint.clearRect((i % layer.width - .5) * dx, (Math.floor(i / layer.width) - .5) * dy, dx, dy);
    }
    if (mask) {
      paint.globalCompositeOperation = 'destination-out';
      paint.drawImage(mask.canvas, 0, 0);
    }
  } else if (mask) masked = clearForecastOverLand(image, mask);
  const result: ChartImage = {
    image: live ? masked : masked.toDataURL(),
    corners: [
      [w, n],
      [e, n],
      [e, s],
      [w, s],
    ],
  };
  if (reusable && typeof result.image === 'string' && result.image.length <= 160000) {
    rasters.set(grid, { layer, field, coast, result });
    if (rasters.size > 32) rasters.delete(rasters.keys().next().value!);
  }
  return result;
}
export function coversForecastTime(layer: Layer, time: number) {
  return (
    time >= Date.parse(layer.frames[0].valid) &&
    time <= Date.parse(layer.frames.at(-1)!.valid)
  );
}

// A single clock for the whole forecast. A short layer is a gap, not a time change.
export function forecastHorizon(layers: Manifest['layers'], reference: number) {
  let hours = 48;
  for (const [key, layer] of Object.entries(layers)) {
    const last = layer?.frames.at(-1);
    if (key === 'radar' || !last) continue;
    hours = Math.max(hours, Math.floor((Date.parse(last.valid) - reference) / 3600000));
  }
  return Math.min(168, hours);
}

// Only offer a jump if a whole-hour position falls inside the layer's window.
export function nearestForecastHour(layer: Layer, reference: number, instant: number) {
  const first = Math.max(0, Math.ceil((Date.parse(layer.frames[0].valid) - reference) / 3600000));
  const last = Math.min(168, Math.floor((Date.parse(layer.frames.at(-1)!.valid) - reference) / 3600000));
  if (first > last) return;
  return instant < Date.parse(layer.frames[0].valid) ? first : last;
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
