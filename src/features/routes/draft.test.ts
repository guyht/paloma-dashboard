import { describe, expect, it } from 'vitest';
import { addPoint, emptyDraft, hoursAt, isRoutable, legs, removeLast, routeId, routeUrl, toRouteResource, totalNm } from './draft';

const A: [number, number] = [-79.9, 9.36];
const B: [number, number] = [-79.9, 9.36 + 1852 / 111_195]; // 1 nm north
const C: [number, number] = [-79.9 + 1852 / (111_195 * Math.cos((9.36 * Math.PI) / 180)), 9.36];

const draftOf = (...pts: [number, number][]) => pts.reduce(addPoint, emptyDraft('Test'));

describe('route drafting', () => {
  it('starts empty and becomes routable at two points', () => {
    const one = draftOf(A);
    expect(isRoutable(one)).toBe(false);
    expect(isRoutable(draftOf(A, B))).toBe(true);
  });

  it('measures one leg at a mile north', () => {
    const [leg] = legs(draftOf(A, B));
    expect(leg.nm).toBeCloseTo(1, 1);
    expect(Math.round(leg.bearing)).toBe(0);
  });

  it('sums legs, not the straight line end to end', () => {
    const d = draftOf(A, B, C);
    const straight = legs(draftOf(A, C))[0].nm;
    expect(totalNm(d)).toBeGreaterThan(straight);
    expect(legs(d)).toHaveLength(2);
  });

  it('undoes the last point', () => {
    expect(removeLast(draftOf(A, B, C)).points).toEqual([A, B]);
  });

  it('does not mutate the draft it was given', () => {
    const first = emptyDraft();
    const second = addPoint(first, A);
    expect(first.points).toHaveLength(0);
    expect(second.points).toHaveLength(1);
  });

  it('gives a passage time, and refuses a useless speed', () => {
    expect(hoursAt(draftOf(A, B), 5)).toBeCloseTo(0.2, 2);
    expect(hoursAt(draftOf(A, B), 0)).toBeNull();
    expect(hoursAt(emptyDraft(), 5)).toBeNull();
  });

  it('writes the GeoJSON shape the chart reads back', () => {
    const body = toRouteResource(draftOf(A, B));
    expect(body.feature.geometry.type).toBe('LineString');
    expect(body.feature.geometry.coordinates).toEqual([A, B]);
    expect(body.name).toBe('Test');
  });

  it('saves on an absolute path with a readable id', () => {
    expect(routeUrl('abc')).toBe('/signalk/v2/api/resources/routes/abc');
    expect(routeId(new Date('2026-12-09T03:04:00Z'))).toMatch(/^paloma-\d{8}-\d{4}$/);
  });
});
