import type { Map as MapLibreMap } from 'maplibre-gl';

/**
 * AIS targets.
 *
 * Signal K publishes them as plain vessel documents; we draw a circle per
 * contact and colour by status. No symbol layer, so no glyphs endpoint is
 * needed and no label can be invented for a contact we cannot see.
 */

export interface Target {
  mmsi: string;
  name: string | null;
  lat: number;
  lon: number;
  sog: number | null;
  cog: number | null;
  kind: 'classA' | 'classB' | 'unknown';
}

const SOURCE = 'ais-targets';
const LAYER = 'ais-targets';

export function parseVessels(body: unknown): Target[] {
  if (!body || typeof body !== 'object') return [];
  const out: Target[] = [];
  for (const [key, raw] of Object.entries(body as Record<string, unknown>)) {
    if (key === 'self' || !raw || typeof raw !== 'object') continue;
    const v = raw as Record<string, unknown>;
    const nav = (v.navigation ?? {}) as Record<string, unknown>;
    const pos = (nav.position ?? {}) as Record<string, unknown>;
    const lat = typeof pos.latitude === 'number' ? pos.latitude : null;
    const lon = typeof pos.longitude === 'number' ? pos.longitude : null;
    if (lat === null || lon === null) continue; // a contact without a fix is not drawable

    const sog = typeof nav.speedOverGround === 'number' ? nav.speedOverGround : null;
    const cog = typeof nav.courseOverGroundTrue === 'number' ? nav.courseOverGroundTrue : null;
    const aisClass = String((v.sensors as Record<string, unknown>)?.aisClass ?? v.aisClass ?? '');

    out.push({
      mmsi: String(v.mmsi ?? key),
      name: typeof v.name === 'string' ? v.name : null,
      lat,
      lon,
      sog,
      cog,
      kind: /b/i.test(aisClass) ? 'classB' : /a/i.test(aisClass) ? 'classA' : 'unknown'
    });
  }
  return out;
}

function collection(targets: Target[]): GeoJSON.FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: targets.map((t) => ({
      type: 'Feature',
      properties: { mmsi: t.mmsi, name: t.name, sog: t.sog, kind: t.kind },
      geometry: { type: 'Point', coordinates: [t.lon, t.lat] }
    }))
  } as GeoJSON.FeatureCollection;
}

export function drawTargets(map: MapLibreMap, targets: Target[]): number {
  const data = collection(targets);
  const existing = map.getSource(SOURCE) as { setData?: (d: unknown) => void } | undefined;

  if (existing?.setData) {
    existing.setData(data);
    return targets.length;
  }

  map.addSource(SOURCE, { type: 'geojson', data });
  map.addLayer({
    id: LAYER,
    type: 'circle',
    source: SOURCE,
    paint: {
      'circle-radius': ['case', ['==', ['get', 'kind'], 'classA'], 6, 4],
      'circle-color': ['case', ['==', ['get', 'kind'], 'classB'], '#69738a', '#151b26'],
      'circle-stroke-color': '#ffffff',
      'circle-stroke-width': 1.5
    }
  });
  return targets.length;
}

export function clearTargets(map: MapLibreMap) {
  if (map.getLayer(LAYER)) map.removeLayer(LAYER);
  if (map.getSource(SOURCE)) map.removeSource(SOURCE);
}

/** Fetch the vessel list once and hand back drawable contacts. */
export async function loadTargets(base = ''): Promise<Target[]> {
  const res = await fetch(`${base}/signalk/v1/api/vessels`.replace(/^\//, ''), { credentials: 'same-origin' });
  if (!res.ok) throw new Error(String(res.status));
  return parseVessels(await res.json());
}

export const AIS_IDS = { source: SOURCE, layer: LAYER };
