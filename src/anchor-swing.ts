import { projectDistance } from './navigation';
import { leg } from './routes.svelte';
import type { Point } from './traffic';

export type SwingHistory = ReadonlyMap<number, number>;
const sectorDegrees = 10;

export function swingCoverage(history: SwingHistory) {
  return history.size ? history.size * sectorDegrees : undefined;
}

export function observeSwing(history: SwingHistory, anchor: Point, position: Point): SwingHistory {
  const { nm, bearing } = leg(anchor, position);
  const distance = nm * 1852;
  const sector = Math.floor(bearing / sectorDegrees);
  if (distance <= (history.get(sector) ?? 0)) return history;
  return new Map(history).set(sector, distance);
}

export function swingFeatures(
  history: SwingHistory,
  anchor: Point,
  radius?: number,
): GeoJSON.FeatureCollection<GeoJSON.Polygon> {
  const features: GeoJSON.Feature<GeoJSON.Polygon>[] = [];
  for (const [sector, distance] of history) {
    const extent = Math.min(distance, radius ?? distance);
    const start = sector * sectorDegrees;
    const ring = [anchor];
    for (const bearing of [start, start + sectorDegrees / 2, start + sectorDegrees]) {
      ring.push(projectDistance(anchor, bearing * Math.PI / 180, extent));
    }
    ring.push(anchor);
    features.push({ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [ring] } });
  }
  return { type: 'FeatureCollection', features };
}
