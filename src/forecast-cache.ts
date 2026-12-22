import { decodeBoatGrid } from './boat-current';
import { observation } from './observation-cache';
import type { Field, Grid, Layer } from './weather';

interface FrameInfo {
  manifest: string;
  modified?: string;
  source: string;
  field: Field;
  run?: string;
  valid: string;
  from: number;
  until: number;
  geometry: Pick<Layer, 'bounds' | 'width' | 'height'>;
}
const infoHeader = 'x-paloma-frame-info';

// Key frames by valid time and model run since providers can reuse frame URLs.
const storeName = 'paloma-forecast-v1';
const frameLimit = 32;

function archiveKey(layer: Layer, index: number) {
  const { url, valid } = layer.frames[index];
  const key = new URL(url);
  key.searchParams.set('_paloma_frame', [layer.run, valid].join('|'));
  return key.href;
}

let foreground = 0;
export function foregroundBusy() {
  return foreground > 0;
}

// Confirmation uses the transport directly: a visited manifest is never proof
// that the server still publishes the same run.
export async function forecastNetwork(url: string, signal: AbortSignal, speculative: boolean, confirmation?: Headers) {
  if (!speculative) foreground++;
  try {
    return await fetch(url, {
      signal, cache: 'no-store', headers: confirmation,
      ...(speculative && { priority: 'low' } as const),
      ...((speculative || confirmation) && { mode: 'same-origin', redirect: 'error' } as const),
    });
  } finally {
    if (!speculative) foreground--;
  }
}

export async function forecastResponse(
  url: string,
  signal: AbortSignal,
  frame?: { layer: Layer; index: number },
  speculative = false,
) {
  let response: Response | undefined;
  try {
    if (frame?.layer.origin?.field === 'radar') response = observation(url, frame.layer.frames[frame.index].valid);
    response ??= await forecastNetwork(url, signal, speculative);
  } catch (error) {
    if (signal.aborted || speculative) throw error;
  }
  if (!speculative && (!response || response.status >= 500)) {
    const previous = await storageBudget(async () => {
      const cache = await globalThis.caches?.open(storeName);
      return cache?.match(frame ? archiveKey(frame.layer, frame.index) : url);
    });
    if (previous && (!frame || matchesLayer(previous, frame.layer, frame.index)))
      return { response: previous, cached: true };
  }
  if (!response?.ok) throw Error('Forecast request failed');
  return { response, cached: false };
}

// Older archive keys did not include geometry. A matching count is insufficient.
function matchesLayer(response: Response, layer: Layer, index: number) {
  const header = response.headers.get(infoHeader);
  if (!header) return false;
  const info: FrameInfo = JSON.parse(decodeURIComponent(header));
  if (!layer.origin || info.valid !== layer.frames[index].valid) return false;
  if (layer.origin.field !== 'radar' && (!info.run || info.run !== layer.run ||
      !Number.isFinite(Date.parse(info.run)))) return false;
  return info.manifest === layer.origin.manifest && info.source === layer.origin.source &&
    info.modified === layer.origin.modified &&
    info.field === layer.origin.field && info.geometry.width === layer.width &&
    info.geometry.height === layer.height && info.geometry.bounds.every((b, i) => b === layer.bounds[i]);
}

// Speculation never populates (or evicts) visited history. Promote on use.
// A warm grid may outlive its archive entry. Deduplicate only while resident.
const visited = new Map<string, WeakRef<Grid>>();
export function visitGrid(layer: Layer, index: number, grid: Grid, info?: FrameInfo) {
  // Runless forecasts have no verified identity outside their manifest.
  if (!info) return;
  const key = archiveKey(layer, index);
  if (visited.get(key)?.deref() === grid) return;
  visited.set(key, new WeakRef(grid));
  if (visited.size > frameLimit) visited.delete(visited.keys().next().value!);
  return saveForecast(key, grid, info);
}

export async function saveForecast(key: string, validated: unknown, info?: FrameInfo, manifestHeaders?: Headers) {
  const saved = await storageBudget(async expired => {
    const cache = await globalThis.caches?.open(storeName);
    if (!cache || expired()) return;
    const headers = new Headers();
    if (info) headers.set(infoHeader, encodeURIComponent(JSON.stringify(info)));
    for (const name of ['Last-Modified', 'ETag']) {
      const value = manifestHeaders?.get(name);
      if (value) headers.set(name, value);
    }
    await cache.put(key, Response.json(validated, { headers }));
    if (!new URL(key).searchParams.has('_paloma_frame')) return true;
    const frames = (await cache.keys()).filter(request => new URL(request.url).searchParams.has('_paloma_frame'));
    for (const old of frames.slice(0, -frameLimit)) {
      visited.delete(old.url);
      await cache.delete(old);
    }
    return true;
  });
  if (!saved) visited.delete(key);
}

export async function archivedFrame(
  manifest: string,
  field: Field,
  time: number,
  signal: AbortSignal,
) {
  const cache = await globalThis.caches?.open(storeName);
  if (!cache) return;
  let match: { info: FrameInfo; response: Response } | undefined;
  for (const key of await cache.keys()) {
    signal.throwIfAborted();
    if (!new URL(key.url).searchParams.has('_paloma_frame')) continue;
    const response = await cache.match(key);
    const header = response?.headers.get(infoHeader);
    if (!response || !header) continue;
    const info: FrameInfo = JSON.parse(decodeURIComponent(header));
    if (
      info.manifest !== manifest ||
      info.field !== field ||
      (info.run && Date.parse(info.run) > time) ||
      time < info.from ||
      (field !== 'radar' && time >= info.until)
    )
      continue;
    if (!match || Date.parse(info.run ?? info.valid) > Date.parse(match.info.run ?? match.info.valid)) {
      match = { info, response };
    }
  }
  if (match && time < match.info.until)
    return { info: match.info, grid: decodeBoatGrid(match.info, await match.response.json()) };
}

// A missing run ID limits reuse to this exact layer in this document.
const publications = new WeakMap<Layer,number>();
let publicationId = 0;
// Do not follow manifest links to other services (or warm observations).
const datedKeys = new WeakMap<Layer, string[]>();
export function warmKey(layer: Layer, index: number) {
  const known = datedKeys.get(layer)?.[index];
  if (known) return known;
  const { origin, run, width, height, bounds } = layer;
  const frame = layer.frames[index];
  if (!origin || origin.field === 'radar' || layer.retrieved || !frame || frame.grid ||
      width * height > 4096) return;
  const manifest = new URL('weather/manifest.json', document.baseURI);
  if (origin.manifest !== manifest.href || manifest.origin !== location.origin) return;
  // The boat publishes dated runs. Only preload direct JSON files under
  // the expected field, whether or not a run directory is present.
  const root = new URL('./', manifest).href;
  if (!frame.url.startsWith(root)) return;
  const path = /^(?:forecast\/\d{8}T\d{2}Z\/)?([a-zA-Z]+)\/[\w-]+\.json$/.exec(frame.url.slice(root.length));
  if (path?.[1] !== origin.field) return;
  if (typeof run !== 'string' || !Number.isFinite(Date.parse(run))) {
    if (!publications.has(layer)) publications.set(layer,++publicationId);
    return 'memory:' + publications.get(layer) + ':' + index;
  }
  const key = new URL(frame.url);
  key.searchParams.set('_model', JSON.stringify([origin.source, origin.field, run, frame.valid, width, height, bounds, origin.cycle ?? origin.modified]));
  if (origin.cycle !== undefined) {
    let keys = datedKeys.get(layer);
    if (!keys) datedKeys.set(layer, keys = []);
    keys[index] = key.href;
  }
  return key.href;
}

// Keep two complete boat cycles while downloading the replacement. Otherwise
// the first new frames would evict the live playhead before handoff.
const warmStore = 'paloma-forecast-warm-v1';
const warmLimit = 768;
const trimBatch = 16;
let writesUntilTrim = 0;
const primed = new Map<string, Grid>();
export function primedGrid(key: string) {
  return primed.get(key);
}

// A visible reader can join a speculative flight during either the lookup
// or the write. Cache Storage has no cancellation API; bound both waits.
async function storageBudget<T>(work: (expired: () => boolean) => Promise<T>): Promise<T | undefined> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let expired = false;
  const deadline = new Promise<undefined>(resolve => {
    // Let cache replies queued behind a long chart paint run before timing out.
    timer = setTimeout(() => {
      timer = setTimeout(() => { expired = true; resolve(undefined); }, 0);
    }, 150);
  });
  try {
    return await Promise.race([work(() => expired), deadline]);
  } catch { return; }
  finally { clearTimeout(timer); }
}

export async function storedGrid(key: string): Promise<Grid | undefined> {
  if (key.startsWith('memory:')) return;
  // Match directly in the named store: avoid an extra trip through the
  // main thread during startup. Bound the body read independently of lookup.
  const hit = await storageBudget(async () => {
    const storage = globalThis.caches;
    if (storage?.match) return storage.match(key, { cacheName: warmStore });
    return (await storage?.open(warmStore))?.match(key);
  });
  if (hit) return storageBudget(() => hit.json());
}

export async function rememberGrid(key: string, grid: Grid) {
  primed.set(key, grid);
  if (primed.size > warmLimit) primed.delete(primed.keys().next().value!);
  if (grid.cached || key.startsWith('memory:')) return;
  return storageBudget(async expired => {
    const cache = await globalThis.caches?.open(warmStore);
    if (!cache || expired()) return;
    await cache.put(key, Response.json(grid));
    // Reserve the next batch instead of enumerating the cache on every frame.
    if (--writesUntilTrim > 0) return;
    writesUntilTrim = trimBatch;
    const frames = await cache.keys();
    for (const old of frames.slice(0, -(warmLimit - trimBatch))) await cache.delete(old);
  });
}