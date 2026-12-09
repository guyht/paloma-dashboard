import { describe, expect, it } from 'vitest';
import { parseRoutes, parseWaypoints } from './RouteLayer';

const line = { feature: { type: 'Feature', geometry: { type: 'LineString', coordinates: [[-79.9, 9.3], [-79.8, 9.4]] } } };

describe('parseRoutes', () => {
  it('reads a route wrapped in a value envelope', () => {
    const [r] = parseRoutes({ 'r1': { value: { name: 'Shelter Bay', ...line } } });
    expect(r.name).toBe('Shelter Bay');
    expect(r.line).toHaveLength(2);
  });

  it('reads a bare feature document', () => {
    expect(parseRoutes({ r1: { name: 'X', ...line } })).toHaveLength(1);
  });

  it('flattens multilinestrings', () => {
    const multi = { value: { name: 'M', feature: { geometry: { type: 'MultiLineString', coordinates: [[[-79.9, 9.3], [-79.8, 9.4]]] } } } };
    expect(parseRoutes({ m: multi })[0].line).toHaveLength(2);
  });

  it('drops routes without two drawable points', () => {
    expect(parseRoutes({ r: { value: { name: 'broken', feature: { geometry: { type: 'LineString', coordinates: [[-79.9, 9.3]] } } } } })).toEqual([]);
    expect(parseRoutes(null)).toEqual([]);
  });
});

describe('parseWaypoints', () => {
  it('reads a point waypoint', () => {
    const [w] = parseWaypoints({ w1: { value: { name: 'Anchorage', feature: { geometry: { type: 'Point', coordinates: [-79.85, 9.35] } } } } });
    expect(w.name).toBe('Anchorage');
    expect(w.at).toEqual([-79.85, 9.35]);
  });

  it('ignores non-point geometries', () => {
    expect(parseWaypoints({ w: { value: { feature: { geometry: { type: 'Polygon', coordinates: [] } } } } })).toEqual([]);
  });
});
