import type { Map as MapLibreMap } from 'maplibre-gl';

/**
 * Own-vessel track.
 *
 * The API returns a MultiLineString whose coordinates and ISO timestamps are
 * parallel arrays; a sample is only kept when its timestamp is valid, inside the
 * requested window, and later than the one before it. Anything else splits the
 * segment rather than drawing a straight line through a gap — a track that
 * invents a course between two fixes is worse than no track.
 */

export interface TrackSegment {
  points: [number, number][]; // [lon, lat]
  from: number;
  to: number;
}

const SOURCE = 'own-track';
const LAYER = 'own-track-line';
const MAX_INPUT = 20000;

const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;

/** Resolution the API expects, from the legacy rule: ~1500 samples per window. */
export function trackResolution(windowMs: number): number {
  const raw = Math.max(1, Math.ceil(windowMs / 1000 / 1500));
  return raw > 5 ? Math.ceil(raw / 5) * 5 : raw;
}

export function trackQuery(from: number, to: number): string {
  const resolution = trackResolution(to - from);
  return new URLSearchParams({
    from: new Date(from).toISOString(),
    to: new Date(to).toISOString(),
    times: 'true',
    resolution: String(resolution)
  }).toString();
}

export function parseTrack(payload: unknown, from: number, to: number): TrackSegment[] {
  if (!payload || typeof payload !== 'object') return [];
  const p = payload as { type?: string; coordinates?: unknown; times?: unknown };
  if (p.type !== 'MultiLineString') return [];
  if (!Array.isArray(p.coordinates) || !Array.isArray(p.times)) return [];
  if (p.coordinates.length !== p.times.length) return [];

  const segments: TrackSegment[] = [];
  let total = 0;

  p.coordinates.forEach((coords, index) => {
    const times = (p.times as unknown[])[index];
    if (!Array.isArray(coords) || !Array.isArray(times) || coords.length !== times.length) return;
    total += coords.length;
    if (total > MAX_INPUT) return;

    let points: [number, number][] = [];
    let segFrom = 0;
    let segTo = 0;

    const flush = () => {
      if (points.length > 1) segments.push({ points, from: segFrom, to: segTo });
      points = [];
    };

    coords.forEach((coord, i) => {
      const stamp = times[i];
      const t = typeof stamp === 'string' && ISO.test(stamp) ? Date.parse(stamp) : NaN;
      const ok = Number.isFinite(t) && t >= from && t <= to && Array.isArray(coord) && coord.length === 2;

      if (!ok) { flush(); return; }
      if (points.length && t <= segTo) flush(); // time went backwards: new segment

      const point: [number, number] = [coord[0], coord[1]];
      if (!points.length) { segFrom = t; points = [point]; } else points.push(point);
      segTo = t;
    });

    flush();
  });

  return segments;
}

export function drawTrack(map: MapLibreMap, segments: TrackSegment[]): number {
  const data = {
    type: 'FeatureCollection',
    features: segments.map((s) => ({
      type: 'Feature',
      properties: {},
      geometry: { type: 'LineString', coordinates: s.points }
    }))
  } as unknown as GeoJSON.FeatureCollection;

  const existing = map.getSource(SOURCE) as { setData?: (d: unknown) => void } | undefined;
  if (existing?.setData) {
    existing.setData(data);
    return segments.length;
  }

  map.addSource(SOURCE, { type: 'geojson', data });
  map.addLayer({
    id: LAYER,
    type: 'line',
    source: SOURCE,
    layout: { 'line-join': 'round', 'line-cap': 'round' },
    paint: { 'line-color': 'rgba(10, 158, 150, 0.55)', 'line-width': 1.5 }
  });
  return segments.length;
}

export function clearTrack(map: MapLibreMap) {
  if (map.getLayer(LAYER)) map.removeLayer(LAYER);
  if (map.getSource(SOURCE)) map.removeSource(SOURCE);
}

export async function loadTrack(from: number, to: number, base = ''): Promise<TrackSegment[]> {
  // Absolute, never relative: a relative path resolves against the app's own
  // directory and the request 404s on /paloma-dashboard/signalk/...
  const url = `/signalk/v1/api/vessels/self/track?${trackQuery(from, to)}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(url, { credentials: 'same-origin', cache: 'no-store', signal: controller.signal });
    if (!res.ok) throw new Error(String(res.status));
    return parseTrack(await res.json(), from, to);
  } finally {
    clearTimeout(timer);
  }
}

export const TRACK_IDS = { source: SOURCE, layer: LAYER };
