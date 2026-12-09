import type { Map as MapLibreMap } from 'maplibre-gl';

/**
 * Routes and waypoints from Signal K resources.
 *
 * Resources are published as GeoJSON features wrapped in `{ value: {...} }`
 * envelopes, and the same route can appear under more than one id. We keep only
 * what can be drawn and never invent a geometry from a heading.
 */

export interface RouteFeature {
  id: string;
  name: string | null;
  /** Route line, [lon, lat] pairs. */
  line: [number, number][];
}

export interface WaypointFeature {
  id: string;
  name: string | null;
  at: [number, number];
}

const ROUTES_SOURCE = 'routes';
const ROUTES_LAYER = 'routes-line';
const WPT_SOURCE = 'waypoints';
const WPT_LAYER = 'waypoints-dot';

type Envelope = { value?: unknown };

function unwrap(raw: unknown): Record<string, unknown> | null {
  if (!raw || typeof raw !== 'object') return null;
  const candidate = (raw as Envelope).value ?? raw;
  return candidate && typeof candidate === 'object' ? (candidate as Record<string, unknown>) : null;
}

function coordsOf(geometry: unknown): [number, number][] {
  if (!geometry || typeof geometry !== 'object') return [];
  const g = geometry as { type?: string; coordinates?: unknown };
  if (!Array.isArray(g.coordinates)) return [];
  if (g.type === 'LineString') return (g.coordinates as [number, number][]).filter(isPair);
  if (g.type === 'MultiLineString') return (g.coordinates as [number, number][][]).flat().filter(isPair);
  return [];
}

const isPair = (p: unknown): p is [number, number] =>
  Array.isArray(p) && p.length >= 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]);

export function parseRoutes(body: unknown): RouteFeature[] {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return [];
  const out: RouteFeature[] = [];
  for (const [id, raw] of Object.entries(body as Record<string, unknown>)) {
    const doc = unwrap(raw);
    if (!doc) continue;
    const line = coordsOf(doc.feature ? (doc.feature as { geometry?: unknown }).geometry : doc.geometry);
    if (line.length < 2) continue;
    const name = typeof doc.name === 'string' ? doc.name : null;
    out.push({ id, name, line });
  }
  return out;
}

export function parseWaypoints(body: unknown): WaypointFeature[] {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return [];
  const out: WaypointFeature[] = [];
  for (const [id, raw] of Object.entries(body as Record<string, unknown>)) {
    const doc = unwrap(raw);
    if (!doc) continue;
    const geometry = (doc.feature as { geometry?: unknown } | undefined)?.geometry ?? doc.geometry;
    const g = geometry as { type?: string; coordinates?: unknown } | undefined;
    if (g?.type !== 'Point' || !isPair(g.coordinates)) continue;
    out.push({ id, name: typeof doc.name === 'string' ? doc.name : null, at: g.coordinates as [number, number] });
  }
  return out;
}

export function drawRoutes(map: MapLibreMap, routes: RouteFeature[], waypoints: WaypointFeature[]) {
  const routeData = {
    type: 'FeatureCollection',
    features: routes.map((r) => ({
      type: 'Feature',
      properties: { id: r.id, name: r.name },
      geometry: { type: 'LineString', coordinates: r.line }
    }))
  } as unknown as GeoJSON.FeatureCollection;

  const wptData = {
    type: 'FeatureCollection',
    features: waypoints.map((w) => ({
      type: 'Feature',
      properties: { id: w.id, name: w.name },
      geometry: { type: 'Point', coordinates: w.at }
    }))
  } as unknown as GeoJSON.FeatureCollection;

  upsert(map, ROUTES_SOURCE, routeData, () => {
    map.addLayer({
      id: ROUTES_LAYER,
      type: 'line',
      source: ROUTES_SOURCE,
      paint: { 'line-color': '#0a9e96', 'line-width': 2, 'line-dasharray': [2, 1.5] }
    });
  });

  upsert(map, WPT_SOURCE, wptData, () => {
    map.addLayer({
      id: WPT_LAYER,
      type: 'circle',
      source: WPT_SOURCE,
      paint: {
        'circle-radius': 5,
        'circle-color': '#ffffff',
        'circle-stroke-color': '#0a9e96',
        'circle-stroke-width': 2
      }
    });
  });

  return { routes: routes.length, waypoints: waypoints.length };
}

function upsert(
  map: MapLibreMap,
  sourceId: string,
  data: GeoJSON.FeatureCollection,
  addLayer: () => void
) {
  const existing = map.getSource(sourceId) as { setData?: (d: unknown) => void } | undefined;
  if (existing?.setData) {
    existing.setData(data);
    return;
  }
  map.addSource(sourceId, { type: 'geojson', data });
  addLayer();
}

export function clearRoutes(map: MapLibreMap) {
  for (const [layer, source] of [
    [ROUTES_LAYER, ROUTES_SOURCE],
    [WPT_LAYER, WPT_SOURCE]
  ] as const) {
    if (map.getLayer(layer)) map.removeLayer(layer);
    if (map.getSource(source)) map.removeSource(source);
  }
}
