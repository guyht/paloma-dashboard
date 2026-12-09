import type { Map as MapLibreMap } from 'maplibre-gl';
import type { Chart } from './catalog';

/**
 * Weather overlays that are already served as chart sources: lightning and
 * radar. They are toggled independently of the base chart, drawn above it and
 * below the vessel, because either one hides the boat if it lands on top.
 */

export interface Overlay {
  id: string;
  name: string;
  /** Which kind of weather it is, for the label and the default opacity. */
  kind: 'lightning' | 'radar';
}

const isOverlay = (chart: Chart) => /lightning|radar/i.test(`${chart.id} ${chart.name}`);

export function overlaysFrom(charts: Chart[]): Overlay[] {
  return charts
    .filter((c) => c.available && c.kind === 'raster' && isOverlay(c))
    .map((c) => ({
      id: c.id,
      name: c.name,
      kind: /lightning/i.test(`${c.id} ${c.name}`) ? 'lightning' : 'radar'
    }));
}

const layerId = (id: string) => `overlay-${id}`;

export function addOverlay(map: MapLibreMap, chart: Chart, opacity = 0.85) {
  if (!chart.available || chart.kind !== 'raster') return false;
  const id = layerId(chart.id);
  if (map.getLayer(id)) return true;

  const source = `src-${id}`;
  if (!map.getSource(source)) {
    map.addSource(source, {
      type: 'raster',
      tiles: [chart.url.replace(/{-y}/g, '{y}')],
      tileSize: 256,
      minzoom: chart.minzoom,
      maxzoom: chart.paintMax ?? chart.maxzoom,
      scheme: chart.scheme
    });
  }

  // Above the chart, below the boat.
  const beneath = ['own-vessel-heading', 'own-vessel-dot'].find((l) => map.getLayer(l));
  map.addLayer(
    {
      id,
      type: 'raster',
      source,
      paint: {
        'raster-opacity': opacity,
        'raster-fade-duration': 0,
        'raster-resampling': 'linear'
      }
    },
    beneath
  );
  return true;
}

export function removeOverlay(map: MapLibreMap, id: string) {
  const layer = layerId(id);
  if (map.getLayer(layer)) map.removeLayer(layer);
  const source = `src-${layer}`;
  if (map.getSource(source)) map.removeSource(source);
}

export function setOverlayOpacity(map: MapLibreMap, id: string, opacity: number) {
  const layer = layerId(id);
  if (map.getLayer(layer)) {
    map.setPaintProperty(layer, 'raster-opacity', Math.min(1, Math.max(0, opacity)));
  }
}
