import { signalk } from '../../lib/signalk/client';
import { fetchPredictions } from './client';
import { heightAt, nextExtreme } from './stations';
import type { Predictions } from './predictions';

/**
 * Tide for the helm: current height and the next high or low.
 *
 * "No tide data" and "0.0 m" are different facts about the water, so the store
 * carries an explicit status rather than a number that could be either.
 */
export const tide = $state<{
  status: 'idle' | 'loading' | 'ready' | 'none';
  station: string | null;
  height: number | null;
  datum: string | null;
  cached: boolean;
  next: { t: number; height: number; kind: 'high' | 'low' } | null;
}>({ status: 'idle', station: null, height: null, datum: null, cached: false, next: null });

let predictions: Predictions | null = null;
let loadedAt = 0;

function apply(now: number) {
  if (!predictions) {
    tide.status = 'none';
    return;
  }
  const height = heightAt(predictions.series, now);
  tide.height = height;
  tide.datum = predictions.datum;
  tide.station = predictions.station.name;
  tide.cached = predictions.cached;
  tide.next = nextExtreme(predictions.series, now);
  tide.status = height === null ? 'none' : 'ready';
}

export async function loadTide(force = false) {
  const lat = signalk.num('navigation.position.latitude');
  const lon = signalk.num('navigation.position.longitude');
  if (lat === null || lon === null) return;

  const now = Date.now();
  if (!force && predictions && now - loadedAt < 30 * 60_000) {
    apply(now);
    return;
  }

  tide.status = 'loading';
  predictions = await fetchPredictions({ lat, lon }, now);
  loadedAt = now;
  apply(now);
}

/** Refresh on the minute so the height walks rather than jumps. */
export function startTide() {
  void loadTide();

  /* At mount there is no position yet: the client connects asynchronously, so
     the first attempt always returns early. Load as soon as a fix arrives. */
  let attempted = false;
  const unsubscribe = signalk.subscribe(() => {
    // Once only: deltas arrive many times a second and a retry per delta
    // hammered the tide API with 168 requests in one test.
    if (attempted || predictions) return;
    if (signalk.num('navigation.position.latitude') === null) return;
    attempted = true;
    void loadTide();
  });
  const tick = window.setInterval(() => {
    if (predictions) apply(Date.now());
  }, 60_000);
  const reload = window.setInterval(() => void loadTide(), 30 * 60_000);
  return () => {
    unsubscribe();
    window.clearInterval(tick);
    window.clearInterval(reload);
  };
}
