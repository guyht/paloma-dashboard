import type { Grid, Layer } from './manifest';
import { makeRamp, packTexture, SWELL_STOPS, WIND_STOPS, type ColourStop } from './field';
import type { Map as MapLibreMap } from 'maplibre-gl';

const SOURCE = 'weather-field';
const LAYER = 'weather-field';

/** Ramps for the layers we draw as a tint. Pressure is contoured, not filled. */
const RAMPS: Partial<Record<Layer['kind'], ColourStop[]>> = {
  wind: WIND_STOPS,
  swell: SWELL_STOPS
};

function rampFor(kind: Layer['kind']) {
  const stops = RAMPS[kind];
  return stops ? makeRamp(stops) : null;
}

/**
 * Paint a weather grid as one texture over the chart.
 *
 * A single image source rather than per-tile rasters: the grid is small, it must
 * be recoloured per layer and per theme, and a texture can be rebuilt in
 * milliseconds. If the Pi later proves it can afford deck.gl, only this function
 * changes.
 */
export function drawField(
  map: MapLibreMap,
  layer: Layer,
  grid: Grid,
  bounds: [number, number, number, number],
  opacity = 0.85
): boolean {
  const ramp = rampFor(layer.kind);
  if (!ramp || grid.width < 2 || grid.height < 2) return false;

  const bytes = packTexture(
    { width: grid.width, height: grid.height, values: grid.values.map((v) => (v === null ? NaN : v)) },
    ramp
  );

  const canvas = document.createElement('canvas');
  canvas.width = grid.width;
  canvas.height = grid.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return false;
  const pixels = new Uint8ClampedArray(bytes.length);
  pixels.set(bytes);
  ctx.putImageData(new ImageData(pixels, grid.width, grid.height), 0, 0);

  const [w, s, e, n] = bounds;
  // Image sources are corner-georeferenced: TL, TR, BR, BL.
  const coordinates: [[number, number], [number, number], [number, number], [number, number]] = [
    [w, n], [e, n], [e, s], [w, s]
  ];

  const existing = map.getSource(SOURCE) as { updateImage?: (o: { url: string; coordinates: unknown }) => void } | undefined;
  const url = canvas.toDataURL('image/png');

  if (existing?.updateImage) {
    existing.updateImage({ url, coordinates });
  } else {
    if (map.getLayer(LAYER)) map.removeLayer(LAYER);
    if (map.getSource(SOURCE)) map.removeSource(SOURCE);
    map.addSource(SOURCE, { type: 'image', url, coordinates });
    map.addLayer({
      id: LAYER,
      type: 'raster',
      source: SOURCE,
      paint: { 'raster-opacity': opacity, 'raster-fade-duration': 0, 'raster-resampling': 'linear' }
    });
  }
  return true;
}

export function setFieldOpacity(map: MapLibreMap, opacity: number) {
  if (map.getLayer(LAYER)) map.setPaintProperty(LAYER, 'raster-opacity', Math.min(1, Math.max(0, opacity)));
}

export function clearField(map: MapLibreMap) {
  if (map.getLayer(LAYER)) map.removeLayer(LAYER);
  if (map.getSource(SOURCE)) map.removeSource(SOURCE);
}

export const FIELD_IDS = { source: SOURCE, layer: LAYER };
