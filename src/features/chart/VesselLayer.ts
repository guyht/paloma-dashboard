import type { Map as MapLibreMap } from 'maplibre-gl';

/**
 * The boat itself.
 *
 * A dot plus a heading stub rather than a symbol: symbol layers need a glyphs
 * endpoint in the style, and a helm that cannot show where the boat is pointing
 * is worse than one drawn with a circle and a line.
 */
const SOURCE = 'own-vessel';
const DOT = 'own-vessel-dot';
const HEADING = 'own-vessel-heading';

const METRES_PER_DEG_LAT = 111_195;
const HEADING_METRES = 180;

function collection(lat: number, lon: number, cog: number | null): GeoJSON.FeatureCollection {
  const features: unknown[] = [
    { type: 'Feature', properties: { kind: 'dot' }, geometry: { type: 'Point', coordinates: [lon, lat] } }
  ];

  if (cog !== null && Number.isFinite(cog)) {
    const dLat = (Math.cos(cog) * HEADING_METRES) / METRES_PER_DEG_LAT;
    const dLon =
      (Math.sin(cog) * HEADING_METRES) /
      (METRES_PER_DEG_LAT * Math.cos((lat * Math.PI) / 180) || 1);
    features.push({
      type: 'Feature',
      properties: { kind: 'heading' },
      geometry: { type: 'LineString', coordinates: [[lon, lat], [lon + dLon, lat + dLat]] }
    });
  }

  return { type: 'FeatureCollection', features } as unknown as GeoJSON.FeatureCollection;
}

export function drawVessel(map: MapLibreMap, lat: number, lon: number, cog: number | null) {
  const data = collection(lat, lon, cog);
  const existing = map.getSource(SOURCE) as { setData?: (d: unknown) => void } | undefined;

  if (existing?.setData) {
    existing.setData(data);
    return;
  }

  map.addSource(SOURCE, { type: 'geojson', data });
  map.addLayer({
    id: HEADING,
    type: 'line',
    source: SOURCE,
    filter: ['==', ['get', 'kind'], 'heading'],
    paint: { 'line-color': '#151b26', 'line-width': 2.5 }
  });
  map.addLayer({
    id: DOT,
    type: 'circle',
    source: SOURCE,
    filter: ['==', ['get', 'kind'], 'dot'],
    paint: {
      // White core with a dark ring: a teal dot on a teal chart disappears.
      'circle-radius': 7,
      'circle-color': '#ffffff',
      'circle-stroke-color': '#151b26',
      'circle-stroke-width': 3
    }
  });
}

export function clearVessel(map: MapLibreMap) {
  for (const id of [DOT, HEADING]) if (map.getLayer(id)) map.removeLayer(id);
  if (map.getSource(SOURCE)) map.removeSource(SOURCE);
}

export const VESSEL_IDS = { source: SOURCE, dot: DOT, heading: HEADING };
