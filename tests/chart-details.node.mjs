import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  chartDetails,
  describeFeature,
  distanceToFeature,
} from '../src/chart-details.ts';
const project = ([x, y]) => ({ x, y });
const tap = { x: 0, y: 0 };
test('chart selection uses the circular footprint, polygon holes and segment interiors', () => {
  const ring = (n) => [
    [-n, -n],
    [n, -n],
    [n, n],
    [-n, n],
    [-n, -n],
  ];
  assert.equal(
    distanceToFeature(
      { type: 'Polygon', coordinates: [ring(50)] },
      project,
      tap,
    ),
    0,
  );
  assert.equal(
    distanceToFeature(
      { type: 'Polygon', coordinates: [ring(50), ring(7)] },
      project,
      tap,
    ),
    7,
  );
  assert.equal(
    distanceToFeature(
      {
        type: 'LineString',
        coordinates: [
          [-50, 3],
          [50, 3],
        ],
      },
      project,
      tap,
    ),
    3,
  );
  assert.equal(
    distanceToFeature({ type: 'Point', coordinates: [3, 4] }, project, tap),
    5,
  );
});
test('retain signed and zero soundings, uncertainty and actual depth intervals', () => {
  const label = (kind, p) => describeFeature(kind, p, 'test', 0);
  assert.equal(label('soundings', { depth_m: 0 }).depth, '0 m');
  assert.equal(label('contours', { depth_m: -1.4 }).depth, '-1.4 m');
  assert.equal(label('contours', { depth_abs_m: 2 }).depth, undefined);
  assert.equal(label('depare', { band: 5, drval1: 3 }).depth, undefined);
  assert.equal(
    label('depare', { sys: 'ft', drval1: 2, drval2: 3 }).depth,
    undefined,
  );
  assert.equal(
    label('depare', { drval1: 0, drval2: 2, interpolated: true }).title,
    'Estimated depth area · 0–2 m',
  );
});
test('deduplicate repeated symbols, preserve separate depths and prioritise hazards across visible layers', () => {
  const f = (source, sourceLayer, properties, x, y) => ({
    source,
    sourceLayer,
    properties,
    geometry: { type: 'Point', coordinates: [x, y] },
  });
  const sounding = f('chartforge:test', 'soundings', { depth_m: 5 }, 4, 3);
  const reef = f(
    'ow-source-seamap',
    'seamark',
    { type: 'rock', water_level: 'covers_and_uncovers' },
    6,
    1,
  );
  const fake = {
    project,
    unproject: () => ({
      lng: 0,
      distanceTo: () => 20,
      wrap: () => ({ toArray: () => [0, 0] }),
    }),
    queryRenderedFeatures: () => [
      sounding,
      sounding,
      reef,
      reef,
      f('chartforge:test', 'soundings', { depth_m: 5 }, 2, 1),
      f('ow-source-seascape-vector', 'soundings', { depth_m: 1 }, 9, 9),
      f('route', 'names', { text: 'private' }, 1, 1),
    ],
  };
  const { items } = chartDetails(fake, tap, 10, [
    { id: 'chartforge:test', name: 'Panama' },
  ]);
  assert.equal(items.length, 3);
  assert.equal(items[0].title, 'Rock');
  assert.match(items[0].description, /covers and uncovers/);
  assert.equal(items[2].distance, 10);
});
