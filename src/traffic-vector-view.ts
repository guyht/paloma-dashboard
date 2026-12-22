import { nearLongitude } from './navigation';
import type { Point, courseVectors } from './traffic';

interface VectorViewport {
  centerLongitude: number;
  shorterEdge: number;
  project: (point: Point) => { x: number; y: number };
  unproject: (point: Point) => Point;
}

type TrafficVectors = ReturnType<typeof courseVectors>;

export function fitTrafficVectors(
  vectors: TrafficVectors,
  viewport: VectorViewport,
): TrafficVectors {
  const features: TrafficVectors['features'] = [];
  const endpoints = new Map<string, { position: Point; offScale: boolean }>();
  const maxLength = viewport.shorterEdge * 0.4;
  const minLength = Math.min(8, maxLength);
  if (maxLength <= 0) return { type: 'FeatureCollection', features };

  for (const feature of vectors.features) {
    const { geometry, properties } = feature;
    if (geometry.type === 'Point') {
      const endpoint = endpoints.get(properties?.target);
      if (endpoint)
        features.push({
          ...feature,
          properties: { ...properties, offScale: endpoint.offScale },
          geometry: { type: 'Point', coordinates: endpoint.position },
        });
      continue;
    }
    const [origin, destination] = geometry.coordinates;
    const start: Point = [
      nearLongitude(origin[0], viewport.centerLongitude),
      origin[1],
    ];
    let end: Point = [nearLongitude(destination[0], start[0]), destination[1]];
    const from = viewport.project(start);
    const to = viewport.project(end);
    const length = Math.hypot(to.x - from.x, to.y - from.y);
    if (!Number.isFinite(length) || length === 0) continue;
    const fitted = Math.max(minLength, Math.min(maxLength, length));
    const offScale = fitted !== length;
    if (offScale) {
      const scale = fitted / length;
      const [longitude, latitude] = viewport.unproject([
        from.x + (to.x - from.x) * scale,
        from.y + (to.y - from.y) * scale,
      ]);
      end = [nearLongitude(longitude, start[0]), latitude];
    }
    features.push({
      ...feature,
      geometry: { type: 'LineString', coordinates: [start, end] },
    });
    if (properties?.kind === 'course')
      endpoints.set(properties.target, { position: end, offScale });
  }
  return { type: 'FeatureCollection', features };
}
