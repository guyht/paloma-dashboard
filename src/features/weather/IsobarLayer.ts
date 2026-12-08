import type { Map as MapLibreMap } from 'maplibre-gl';
import type { Grid, Layer } from './manifest';
import { isobars, type PressureGrid } from './isobars';

const SOURCE = 'weather-isobars';
const LAYER = 'weather-isobars';

function toPressureGrid(grid: Grid, bounds: [number, number, number, number]): PressureGrid {
  return {
    width: grid.width,
    height: grid.height,
    values: grid.values.map((v) => (v === null ? NaN : v)),
    bounds
  };
}

/**
 * Draw pressure isobars as MapLibre line features.
 *
 * Labels are deliberately not drawn yet: a symbol layer needs a glyphs endpoint
 * in the style, and inventing a font server at the helm would be worse than
 * plain contours. The contour values are already in the feature properties, so a
 * label pass is additive when glyphs are hosted.
 */
export function drawIsobars(
  map: MapLibreMap,
  layer: Layer,
  grid: Grid,
  bounds: [number, number, number, number],
  interval = 4
): number {
  if (layer.kind !== 'pressure') return 0;
  const collection = isobars(toPressureGrid(grid, bounds), interval);
  if (!collection.features.length) return 0;

  const data = collection as unknown as GeoJSON.FeatureCollection;

  const existing = map.getSource(SOURCE) as { setData?: (d: unknown) => void } | undefined;
  if (existing?.setData) {
    existing.setData(data);
  } else {
    if (map.getLayer(LAYER)) map.removeLayer(LAYER);
    if (map.getSource(SOURCE)) map.removeSource(SOURCE);
    map.addSource(SOURCE, { type: 'geojson', data });
    map.addLayer({
      id: LAYER,
      type: 'line',
      source: SOURCE,
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': 'rgba(24, 40, 56, 0.55)',
        'line-width': ['case', ['==', ['%', ['get', 'pressure'], 20], 0], 1.6, 1],
        'line-opacity': 0.9
      }
    });
  }
  return collection.features.length;
}

export function clearIsobars(map: MapLibreMap) {
  if (map.getLayer(LAYER)) map.removeLayer(LAYER);
  if (map.getSource(SOURCE)) map.removeSource(SOURCE);
}

export const ISOBAR_IDS = { source: SOURCE, layer: LAYER };
