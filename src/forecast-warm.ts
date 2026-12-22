import { foregroundBusy, primedGrid, warmKey } from './forecast-cache';
import { primeObservation } from './observation-cache';
import { recentFrame } from './observations';
import {
  frameAt,
  radarFrameIndex,
  loadManifest,
  nearestFrame,
  primeFrame,
  type Field,
  type Layer,
  type Manifest,
} from './weather';

type Target = { layer: Layer; index: number; key: string };
type Focus = (
  feed: Manifest | undefined,
  field: Field,
  index: number,
  contours?: boolean,
) => void;
let focus: Focus | undefined;
let latest: { feed: Manifest; at: number } | undefined;

// An immediate first paint only. The panel still checks the feed on every mount.
export function initialForecast() {
  if (latest && Date.now() - latest.at < 60000) return latest.feed;
}

export function focusForecast(...selection: Parameters<Focus>) {
  focus?.(...selection);
}

function targets(
  feed: Manifest,
  field: Field,
  index: number,
  contours = false,
  direction = 1,
) {
  const queue = new Map<string, Target>();
  const add = (layer: Layer, i: number) => {
    const key = warmKey(layer, i);
    if (key && !primedGrid(key)) queue.set(key, { layer, index: i, key });
  };
  const primary = feed.layers[field];
  const now = Date.now();
  const group = Object.values(feed.layers).flatMap((layer) =>
    layer && layer.origin?.field !== 'radar'
      ? [{ layer, start: nearestFrame(layer, now) }]
      : [],
  );
  const companions: Field[] =
    field === 'gust'
      ? ['wind']
      : field === 'wave'
        ? ['waveDirection', 'wavePeriod']
        : field === 'swell'
          ? ['swellDirection', 'swellPeriod']
          : [];
  if (contours && field !== 'pressure') companions.push('pressure');
  function column(i: number) {
    const frame = primary?.frames[i];
    if (!frame || !primary) return;
    add(primary, i);
    for (const name of companions) {
      const layer = feed.layers[name];
      if (layer && layer.run === primary.run)
        add(layer, frameAt(layer, frame.valid));
    }
  }
  column(index);
  // First load the current column across all model fields. Subsequent
  // columns favour wind or a selected field, then fan out across the run.
  for (const { layer, start } of group) add(layer, start);
  for (let distance = 1; distance <= 8; distance++) {
    column(index + distance * direction);
    column(index - distance * direction);
  }
  const span = Math.min(
    384,
    Math.max(0, ...group.map(({ layer }) => layer.frames.length)),
  );
  for (let distance = 1; distance < span && queue.size < 384; distance++) {
    for (const { layer, start } of group) {
      add(layer, start + distance);
      add(layer, start - distance);
    }
  }
  return [...queue.values()];
}

type Bounds = Layer['bounds'];

// Only warm the visible part of the onboard satellite scan. Let the HTTP
// cache handle tile reuse with the publisher's own headers.
async function observations(
  feed: Manifest,
  signal: AbortSignal,
  viewport?: () => Bounds | undefined,
) {
  const now = Date.now();
  const radar = feed.layers.radar;
  const scan = radar?.frames[radarFrameIndex(radar, now)];
  const strikes = recentFrame(feed.lightning, now, 15 * 60000);
  const root = new URL('weather/', document.baseURI);
  const jobs: [string, string][] = [];
  if (scan) jobs.push([scan.url, scan.valid]);
  if (strikes) jobs.push([strikes.url, String(strikes.valid)]);
  if (viewport) jobs.push([new URL('ndbc.txt', root).href, 'stations']);
  for (const [url, stamp] of jobs) {
    if (signal.aborted) return;
    await primeObservation(
      url,
      stamp,
      AbortSignal.any([signal, AbortSignal.timeout(5000)]),
    ).catch(() => {});
  }
  const sat = feed.satellite,
    bounds = viewport?.();
  if (!sat || !bounds || sat.minzoom > 22 || root.origin !== location.origin)
    return;
  const frame = recentFrame(sat, now, sat.maxAgeMs);
  if (
    !frame?.url.startsWith(root.href + 'satellite/') ||
    /[?#]/.test(frame.url)
  )
    return;
  const z = sat.minzoom,
    n = 2 ** z;
  const x = (lon: number) => Math.floor(((lon + 180) / 360) * n);
  const y = (lat: number) =>
    Math.floor(
      ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * n,
    );
  let left = 8;
  for (
    let i = Math.max(0, x(Math.max(bounds[0], sat.bounds[0])));
    i <= Math.min(n - 1, x(Math.min(bounds[2], sat.bounds[2])));
    i++
  ) {
    for (
      let j = Math.max(0, y(Math.min(bounds[3], sat.bounds[3])));
      j <= Math.min(n - 1, y(Math.max(bounds[1], sat.bounds[1])));
      j++
    ) {
      if (signal.aborted || left-- <= 0) return;
      const url = frame.url
        .replace('{z}', String(z))
        .replace('{x}', String(i))
        .replace('{y}', String(j));
      await fetch(url, {
        signal,
        mode: 'same-origin',
        redirect: 'error',
        priority: 'low',
      })
        .then((r) => r.blob())
        .catch(() => {});
    }
  }
}

export function warmForecast(viewport?: () => Bounds | undefined) {
  let queue: Target[] = [];
  let controller: AbortController | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const connection = (
    navigator as Navigator & {
      connection?: EventTarget & { saveData?: boolean };
    }
  ).connection;
  const paused = () =>
    document.hidden || connection?.saveData || navigator.onLine === false;
  let failures = 0;
  let refresh: ReturnType<typeof setTimeout> | undefined;
  let observationRequest: AbortController | undefined;
  let pendingObservations: (() => void) | undefined;
  function startObservations() {
    const start = pendingObservations;
    pendingObservations = undefined;
    start?.();
  }
  let lastIndex = 0;
  let retryDelay = 15000;
  function recheck(delay: number) {
    clearTimeout(refresh);
    refresh = setTimeout(() => {
      requested = false;
      schedule(0);
    }, delay);
  }
  let requested = false;
  let stopped = false;
  function schedule(delay: number) {
    if (
      !stopped &&
      !paused() &&
      !controller &&
      !timer &&
      (!requested || queue.length)
    )
      timer = setTimeout(pump, delay);
  }
  focus = (feed, field, index, contours) => {
    // Public and observation displays have their own clocks. They cannot
    // displace or postpone the onboard refresh (including on first launch).
    if (!feed || feed.cached || feed.retrieved) {
      if (paused()) {
        latest = undefined;
        queue = [];
      }
      return;
    }
    requested = true;
    if (latest?.feed !== feed) {
      // A new manifest may reuse the same frame URLs. Drop the old request,
      // not just its queue; changing the selection within a feed is harmless.
      controller?.abort();
      controller = undefined;
      failures = 0;
      retryDelay = 15000;
      recheck(5 * 60000);
      observationRequest?.abort();
      observationRequest = new AbortController();
      const request = observationRequest;
      // Wait for the first model read (including the cache lookup).
      // A timer alone races the wind request on a busy first chart paint.
      pendingObservations = () => {
        if (!request.signal.aborted && !paused())
          void observations(feed, request.signal, viewport);
      };
      lastIndex = index;
      latest = { feed, at: Date.now() };
    }
    queue = targets(feed, field, index, contours, index < lastIndex ? -1 : 1);
    lastIndex = index;
    if (!queue.length) startObservations();
    schedule(20);
  };
  async function pump() {
    timer = undefined;
    if (stopped || paused()) return;
    if (foregroundBusy()) return schedule(100);
    const request = (controller = new AbortController());
    const batch = queue;
    let next: Target | undefined;
    const signal = AbortSignal.any([
      controller.signal,
      AbortSignal.timeout(5000),
    ]);
    try {
      if (!requested) {
        const feed = await loadManifest(signal, true);
        if (requested || signal.aborted) return;
        controller = undefined;
        const wind = feed.layers.wind;
        focus?.(feed, 'wind', wind ? nearestFrame(wind, Date.now()) : 0);
      } else {
        next = queue.shift();
        if (next && !primedGrid(next.key)) {
          await primeFrame(next.layer, next.index, signal);
          failures = 0;
        }
      }
    } catch {
      if (request.signal.aborted) {
        if (next && batch === queue && paused()) queue.unshift(next);
      } else if (!next || ++failures >= 4) {
        recheck(retryDelay);
        retryDelay = Math.min(300000, retryDelay * 2);
        queue = [];
        requested = true;
        failures = 0;
      }
    } finally {
      if (controller === request) {
        if (next) startObservations();
        controller = undefined;
        schedule(12);
      }
    }
  }
  function changed() {
    if (paused()) {
      clearTimeout(timer);
      timer = undefined;
      controller?.abort();
      observationRequest?.abort();
    } else {
      requested = false;
      schedule(180);
    }
  }
  document.addEventListener('visibilitychange', changed);
  connection?.addEventListener?.('change', changed);
  globalThis.addEventListener?.('online', changed);
  globalThis.addEventListener?.('offline', changed);
  schedule(0);
  return () => {
    stopped = true;
    clearTimeout(refresh);
    observationRequest?.abort();
    document.removeEventListener('visibilitychange', changed);
    connection?.removeEventListener?.('change', changed);
    globalThis.removeEventListener?.('online', changed);
    globalThis.removeEventListener?.('offline', changed);
    clearTimeout(timer);
    controller?.abort();
    focus = latest = undefined;
  };
}
