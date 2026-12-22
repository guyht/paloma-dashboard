import { expect, test } from '@playwright/test';
import { fitTrafficVectors } from '../src/traffic-vector-view';
import type { courseVectors, Point } from '../src/traffic';

function vector(from: Point, to: Point): ReturnType<typeof courseVectors> {
  return {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: { kind: 'course', target: 'one' },
        geometry: { type: 'LineString', coordinates: [from, to] },
      },
      {
        type: 'Feature',
        properties: { kind: 'endpoint', target: 'one' },
        geometry: { type: 'Point', coordinates: to },
      },
    ],
  };
}

test('show compact course vectors across the date line and identify off-scale endpoints', () => {
  const viewport = {
    centerLongitude: 180,
    shorterEdge: 100,
    project: ([lon, lat]: Point) => ({ x: lon * 100, y: lat * 100 }),
    unproject: ([x, y]: Point): Point => [x / 100, y / 100],
  };
  for (const { to, length, offScale } of [
    { to: -179.99, length: 0.08, offScale: true },
    { to: -179.81, length: 0.2, offScale: false },
    { to: -175.01, length: 0.4, offScale: true },
  ]) {
    const { features } = fitTrafficVectors(
      vector([179.99, 0], [to, 0]),
      viewport,
    );
    const [line, marker] = features;
    if (line.geometry.type !== 'LineString')
      throw new Error('Expected a course line');
    expect(line.geometry.coordinates[1][0]).toBeCloseTo(179.99 + length);
    expect(marker.geometry).toEqual({
      type: 'Point',
      coordinates: line.geometry.coordinates[1],
    });
    expect(marker.properties?.offScale).toBe(offScale);
  }
  expect(
    fitTrafficVectors(vector([0, 0], [1, 1]), { ...viewport, shorterEdge: 0 })
      .features,
  ).toEqual([]);
});
