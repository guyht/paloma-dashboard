import type { RasterChart } from './charts';
import type { Map as HelmMap, addProtocol, removeProtocol } from 'maplibre-gl';

// Do not intercept observation layers, signed URLs or third-party imagery.
export function cacheableChart(chart: RasterChart) {
  if (
    /(?:^|[^a-z0-9])(?:online|live|radar|lightning|(?:un|non?)[\s_.-]*cached?)(?![a-z0-9])/i.test(
      chart.id + ' ' + chart.name + ' ' + chart.url,
    )
  )
    return false;
  return /^\/signalk\/chart-tiles\/[\w-][\w.-]*\/\{z\}\/\{x\}\/\{y\}(?:\.(?:png|jpe?g|webp))?$/.test(
    chart.url,
  );
}

type Tile = { x: number; y: number; z: number };
const xyz = ({ x, y, z }: Tile) => `${z}/${x}/${y}`;
const mercatorY = (lat: number) => (1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2;

// Speculation only: do not request deep Navionics previews. Visible zoom
// and overzoom remain entirely under the catalogue's source settings.
export function chartCeiling(chart: RasterChart) {
  const cap = /navionics/i.test(chart.id + ' ' + chart.name) ? 16 : 22;
  return Math.min(cap, chart.maxzoom ?? cap);
}

// MapLibre supplies the actual raster coverage (256px tiles, rounded zoom,
// bearing and world copies). Rank children and edge neighbours separately.
export function nearby(chart: RasterChart, visible: Tile[], center: { lng: number; lat: number }, detailLimit = 8) {
  const min = chart.minzoom ?? 0,
    max = chartCeiling(chart);
  const bounds = chart.bounds ?? [-180, -90, 180, 90];
  if (
    !Number.isInteger(min) ||
    !Number.isInteger(max) ||
    !Array.isArray(bounds) ||
    bounds.length !== 4 ||
    !bounds.every(Number.isFinite)
  )
    return [];
  const [west, south, east, north] = bounds;
  if (!(west < east && south < north)) return [];
  const top = mercatorY(north),
    bottom = mercatorY(south);
  const seen = new Set(visible.map(xyz));
  const detail: Tile[] = [],
    pan: Tile[] = [];
  function add(list: Tile[], z: number, x: number, y: number) {
    const n = 2 ** z;
    const tile = { z, x: (x + n) % n, y };
    if (z < min || z > max || y < 0 || y >= n || seen.has(xyz(tile))) return;
    if (
      tile.x + 1 <= (n * (west + 180)) / 360 ||
      tile.x >= (n * (east + 180)) / 360 ||
      y + 1 <= n * top ||
      y >= n * bottom
    )
      return;
    seen.add(xyz(tile));
    list.push(tile);
  }
  for (const { x, y, z } of visible) {
    for (const dx of [0, 1]) for (const dy of [0, 1]) add(detail, z + 1, 2 * x + dx, 2 * y + dy);
    for (const d of [-1, 1]) {
      add(pan, z, x + d, y);
      add(pan, z, x, y + d);
    }
  }
  const cx = (center.lng + 180) / 360,
    cy = mercatorY(center.lat);
  function distance({ x, y, z }: Tile) {
    const dx = (x + 0.5) / 2 ** z - cx;
    return Math.hypot(dx - Math.round(dx), (y + 0.5) / 2 ** z - cy);
  }
  const closest = (a: Tile, b: Tile) => distance(a) - distance(b);
  return [...detail.sort(closest).slice(0, detailLimit), ...pan.sort(closest).slice(0, 4)];
}

const cacheName = 'paloma-chart-v1';
const hour = 60 * 60 * 1000;
const byteLimit = 512 * 1024;
const tileLimit = 128;

// Cache.keys() is insertion ordered. Share one sweep across a burst of writes;
// no storage writes sit on the visible tile's path to the renderer.
let writing = 0;
async function save(cache: Cache, key: string, response: Response) {
  writing++;
  try {
    await cache.put(key, response);
  } finally {
    if (--writing === 0) {
      const keys = await cache.keys();
      const old = keys.slice(0, Math.max(0, keys.length - tileLimit));
      await Promise.all(old.map((request) => cache.delete(request)));
    }
  }
}

export function mayStore(headers: Headers) {
  const control = headers.get('Cache-Control') ?? '';
  const vary = headers.get('Vary') ?? '';
  return (
    !/\bno-(?:cache|store)\b/i.test(control) &&
    vary.split(',').every((v) => /^(?:accept-encoding|origin)?$/i.test(v.trim()))
  );
}

export function expiresAt(headers: Headers, now: number, fallback = hour) {
  const control = headers.get('Cache-Control') ?? '';
  const limits = control.split(',').filter((v) => /^\s*max-age\b/i.test(v));
  const maxAge = limits.length && /^\s*max-age\s*=\s*("?)(\d+)\1\s*$/i.exec(limits[0]);
  const ageSeconds = headers.get('Age') ?? '0';
  if (limits.length > 1 || (limits.length && !maxAge) || !/^\d+$/.test(ageSeconds)) return 0;
  const date = headers.has('Date') ? Date.parse(headers.get('Date')!) : now;
  const age = Math.max(Number(ageSeconds) * 1000, now - date);
  const ttl = maxAge
    ? Number(maxAge[2]) * 1000
    : headers.has('Expires')
      ? Date.parse(headers.get('Expires')!) - date
      : fallback;
  return now + Math.min(hour, ttl) - age;
}

// Decode once. Only a successful bitmap (never a login page, truncated image
// or error body) can enter the store. MapLibre accepts this bitmap directly.
async function decode(blob: Blob, signal: AbortSignal) {
  const type = blob.type.split(';')[0];
  if (type && !/^(?:image\/(?:png|jpe?g|webp)|application\/octet-stream)$/.test(type))
    throw Error('Not a raster tile');
  signal.throwIfAborted();
  const bitmap = await createImageBitmap(blob);
  if (signal.aborted) {
    bitmap.close();
    signal.throwIfAborted();
  }
  return bitmap;
}

// Cache Storage can be blocked or slow to initialise in a private window.
// Never let it stall a visible request (or prefetch if nothing can persist).
let opening: Promise<Cache> | undefined;
async function lookup(key: string) {
  // A desktop viewport can request dozens of tiles in a single paint.
  const handle = opening ??= globalThis.caches?.open(cacheName);
  const cache = await handle?.finally(() => { if (opening === handle) opening = undefined; });
  return { cache, hit: await cache?.match(key) };
}

export async function loadTile(chart: RasterChart, tile: Tile, signal: AbortSignal, warm = false, onLateStore?: () => void) {
  signal.throwIfAborted();
  if (!cacheableChart(chart)) throw Error('Not a local chart');
  const path = chart.url.replace('{z}/{x}/{y}', xyz(tile));
  const url = new URL(path, location.origin).href;
  const key = url + '?_chart=' + encodeURIComponent(chart.id);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<undefined>((resolve) => {
    // A long WebGL paint can queue both the cache reply and the deadline.
    // Give already-queued replies one task turn before issuing a duplicate GET.
    timer = setTimeout(() => {
      timer = setTimeout(() => { opening = undefined; resolve(undefined); }, 0);
    }, 150);
  });
  const pending = lookup(key).catch(() => undefined);
  const local = await Promise.race([pending, deadline]);
  clearTimeout(timer);
  const { cache, hit } = local ?? {};
  if (hit) {
    const until = Number(hit.headers.get('x-chart-until'));
    if (hit.status === 200 && until > Date.now() && until <= Date.now() + hour) {
      try {
        const data = await decode(await hit.blob(), signal);
        if (until > Date.now()) return { data, expires: new Date(until), reusable: true };
        data.close();
      } catch {
        signal.throwIfAborted();
      }
    }
    void cache?.delete(key).catch(() => {});
  }
  signal.throwIfAborted();
  if (warm && !cache) throw Error('Chart cache unavailable');
  // Bound the extra disk wait from the paint deadline, not from when the
  // network finishes. Only retain the handle, never a late stale bitmap.
  const lateCache = cache ? undefined : Promise.race([
    pending.then(result => result?.cache),
    new Promise<undefined>(resolve => { timer = setTimeout(() => resolve(undefined), 2500); }),
  ]).finally(() => clearTimeout(timer));
  const response = await fetch(url, {
    signal,
    mode: 'same-origin',
    redirect: 'error',
    cache: 'no-store',
    priority: warm ? 'low' : 'auto',
  });
  if (response.status !== 200 && response.status !== 204)
    throw Object.assign(Error('Chart tile unavailable'), { status: response.status });
  const permitted = mayStore(response.headers);
  const until = expiresAt(response.headers, Date.now(), permitted ? hour : 0);
  const blob = await response.blob();
  signal.throwIfAborted();
  const data = response.status === 204 ? new ArrayBuffer(0) : await decode(blob, signal);
  const fresh = until > Date.now();
  // MapLibre keeps the prior timer if expires is omitted on reload. An epoch
  // Date clears it without feeding the expired-tile retry loop. Fetch again
  // on the next protocol request, never grant stale bytes a fresh hour.
  const expires = new Date(fresh ? until : 0);
  if (response.status === 204 || !fresh || blob.size > byteLimit || !permitted)
    return { data, expires, reusable: false };
  const saved = new Response(blob, { headers: { 'x-chart-until': String(until) } });
  if (!cache) {
    // A cold WebKit store can miss the paint deadline for the entire viewport.
    // Let it catch up off the render path, without retaining blobs indefinitely.
    void lateCache?.then(async late => {
      if (!late || signal.aborted || until <= Date.now()) return;
      await save(late, key, saved);
      onLateStore?.();
    }).catch(() => {});
    return { data, expires, reusable: false };
  }
  const stored = save(cache, key, saved).then(
    () => true,
    () => false,
  );
  return { data, expires, reusable: !warm || (await stored) };
}

let nextProtocol = 0;
let visibleRequests = 0;
// One low-priority lane for the workspace, preempted by either pane.
let primaryLane: { cancel: () => void; schedule: () => void } | undefined;

// Protocol registration is global, selection is not: each pane owns its own
// handler until its chart changes or the map is removed.
export function installChartCache(
  map: HelmMap,
  chart: RasterChart,
  register: typeof addProtocol,
  unregister: typeof removeProtocol,
  primary: boolean,
) {
  if (!cacheableChart(chart) || typeof createImageBitmap !== 'function') return;
  const protocol = `paloma-chart-${++nextProtocol}`;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let batch: AbortController | undefined;
  let anchor: ReturnType<HelmMap['getCenter']> | undefined;
  let reusable = false;
  let stopped = false;
  const connection = (
    navigator as Navigator & {
      connection?: EventTarget & { saveData?: boolean };
    }
  ).connection;
  const paused = () => stopped || visibleRequests || document.hidden || connection?.saveData;
  function cancel() {
    clearTimeout(timer);
    timer = undefined;
    batch?.abort();
    batch = undefined;
    anchor = undefined;
  }
  // The other split pane pans us via jumpTo, without a dragstart. Ignore
  // subpixel follow updates so a stationary vessel doesn't restart the queue.
  function moved() {
    if (anchor && map.project(anchor).dist(map.project(map.getCenter())) > 16) cancel();
  }
  function resume() {
    cancel();
    schedule();
  }

  async function warm() {
    timer = undefined;
    if (
      paused() ||
      map.isMoving() ||
      !map.isSourceLoaded('local-chart') ||
      map.getContainer().checkVisibility?.({ visibilityProperty: true }) === false
    )
      return;
    const coverage = map.coveringTiles({
      tileSize: 256,
      roundZoom: true,
      minzoom: chart.minzoom,
      maxzoom: chart.maxzoom,
    });
    anchor = map.getCenter();
    const plan = nearby(
      chart,
      coverage.map((t) => t.canonical),
      anchor,
      // A portrait screen typically straddles three by four XYZ tiles.
      // Cover its corners too, without chasing every off-screen child.
      Math.min(16, Math.max(8, coverage.length + 4)),
    );
    const work = new AbortController();
    batch = work;
    const timeout = setTimeout(() => work.abort(), 12000);
    try {
      for (const tile of plan) {
        if (paused() || work.signal.aborted) return;
        const { data, reusable } = await loadTile(chart, tile, work.signal, true);
        if ('close' in data) data.close();
        if (!reusable) break;
      }
    } finally {
      clearTimeout(timeout);
    }
  }
  function schedule() {
    if (primary && reusable && !paused() && !timer && !batch)
      timer = setTimeout(() => void warm().catch(() => {}), 400);
  }
  register(protocol, async ({ url }, controller) => {
    const match = /^tiles\/([0-9]+)\/([0-9]+)\/([0-9]+)$/.exec(url.split('://')[1]);
    if (!match) throw Error('Invalid chart tile');
    const [, z, x, y] = match;
    visibleRequests++;
    primaryLane?.cancel();
    try {
      const result = await loadTile(chart, { z: +z, x: +x, y: +y }, controller.signal, false, () => {
        reusable = true;
        schedule();
      });
      reusable ||= result.reusable;
      return result;
    } finally {
      visibleRequests--;
      primaryLane?.schedule();
    }
  });
  function stop() {
    if (stopped) return;
    stopped = true;
    cancel();
    if (primaryLane?.cancel === cancel) primaryLane = undefined;
    map.off('zoomstart', cancel);
    map.off('dragstart', cancel);
    map.off('move', moved);
    map.off('moveend', schedule);
    map.off('sourcedata', schedule);
    map.off('resize', resume);
    document.removeEventListener('visibilitychange', resume);
    connection?.removeEventListener?.('change', resume);
    map.off('remove', stop);
    unregister(protocol);
  }
  if (primary) {
    primaryLane = { cancel, schedule };
    map.on('zoomstart', cancel);
    map.on('dragstart', cancel);
    map.on('move', moved);
    map.on('moveend', schedule);
    map.on('sourcedata', schedule);
    map.on('resize', resume);
    document.addEventListener('visibilitychange', resume);
    connection?.addEventListener?.('change', resume);
  }
  map.on('remove', stop);
  return { url: `${protocol}://tiles/{z}/{x}/{y}`, stop };
}
