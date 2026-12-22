import { foregroundBusy, primedGrid, warmKey } from './forecast-cache';
import { frameAt, loadManifest, nearestFrame, primeFrame, type Field, type Layer, type Manifest } from './weather';

type Target = { layer: Layer; index: number; key: string };
type Focus = (feed: Manifest | undefined, field: Field, index: number, contours?: boolean) => void;
let focus: Focus | undefined;
let latest: { feed: Manifest; at: number } | undefined;

// An immediate first paint only. The panel still checks the feed on every mount.
export function initialForecast() {
  if (latest && Date.now() - latest.at < 60000) return latest.feed;
}

export function focusForecast(...selection: Parameters<Focus>) {
  focus?.(...selection);
}

function targets(feed: Manifest, field: Field, index: number, contours = false) {
  const queue = new Map<string, Target>();
  const add = (layer: Layer, i: number) => {
    const key = warmKey(layer, i);
    if (key && !primedGrid(key)) queue.set(key, { layer, index: i, key });
  };
  // Fill the default timeline before fetching secondary outlook fields.
  const primary = feed.layers[field];
  const group = (['wind', 'gust', 'wave'] as const).flatMap(name => {
    const layer = feed.layers[name];
    return layer ? [{ layer, start: nearestFrame(layer, Date.now()) }] : [];
  });
  const companions: Field[] = field === 'gust' ? ['wind'] :
    field === 'wave' ? ['waveDirection', 'wavePeriod'] :
    field === 'swell' ? ['swellDirection', 'swellPeriod'] : [];
  if (contours && field !== 'pressure') companions.push('pressure');
  function column(i: number) {
    const frame = primary?.frames[i];
    if (!frame || !primary) return;
    add(primary, i);
    for (const name of companions) {
      const layer = feed.layers[name];
      if (layer && layer.run === primary.run) add(layer, frameAt(layer, frame.valid));
    }
  }
  column(index);
  // On a slow link, interleaving gusts, waves and past frames here leaves
  // holes at +21 h and +24 h. Keep the same single low-priority request.
  if (field === 'wind' && primary && index === nearestFrame(primary, Date.now())) {
    for (let offset = 1; offset <= 8; offset++) column(index + offset);
  }
  for (let offset = 0; offset < 3; offset++) {
    for (const { layer, start } of group) add(layer, start + offset);
  }
  for (let distance = 1; distance <= 32; distance++) {
    column(index + distance);
    column(index - distance);
  }
  return [...queue.values()];
}

export function warmForecast() {
  let queue: Target[] = [];
  let controller: AbortController | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const connection = (navigator as Navigator & { connection?: EventTarget & { saveData?: boolean } }).connection;
  const paused = () => document.hidden || connection?.saveData || navigator.onLine === false;
  let failures = 0;
  let resumeAfter = 0;
  let requested = false;
  let stopped = false;
  function schedule(delay: number) {
    if (!stopped && !paused() && !controller && !timer && (!requested || queue.length) && Date.now() >= resumeAfter)
      timer = setTimeout(pump, delay);
  }
  focus = (feed, field, index, contours) => {
    requested = true;
    if (feed?.cached || feed?.retrieved) feed = undefined;
    if (!feed || latest?.feed !== feed) {
      // A new manifest may reuse the same frame URLs. Drop the old request,
      // not just its queue; changing the selection within a feed is harmless.
      controller?.abort();
      controller = undefined;
      failures = resumeAfter = 0;
      latest = feed && { feed, at: Date.now() };
    }
    queue = feed ? targets(feed, field, index, contours) : [];
    schedule(20);
  };
  async function pump() {
    timer = undefined;
    if (stopped || paused()) return;
    if (foregroundBusy()) return schedule(100);
    const request = controller = new AbortController();
    const batch = queue;
    let next: Target | undefined;
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(5000)]);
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
      } else if (!next || ++failures >= 2) {
        // No retry loop on a missing manifest or a broken run. Wait for a
        // later panel selection or refresh, never retry on a timer.
        resumeAfter = Date.now() + 60000;
        queue = [];
        requested = true;
        failures = 0;
      }
    } finally {
      if (controller === request) {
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
    } else schedule(120);
  }
  document.addEventListener('visibilitychange', changed);
  connection?.addEventListener?.('change', changed);
  globalThis.addEventListener?.('online', changed);
  globalThis.addEventListener?.('offline', changed);
  schedule(120);
  return () => {
    stopped = true;
    document.removeEventListener('visibilitychange', changed);
    connection?.removeEventListener?.('change', changed);
    globalThis.removeEventListener?.('online', changed);
    globalThis.removeEventListener?.('offline', changed);
    clearTimeout(timer);
    controller?.abort();
    focus = latest = undefined;
  };
}