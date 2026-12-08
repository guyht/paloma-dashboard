import { describe, expect, it } from 'vitest';
import { isobars, niceThresholds, sampleAt, type PressureGrid } from './isobars';

/** A west-to-east pressure ramp: 1000 hPa at the west edge, 1020 at the east. */
function ramp(width = 20, height = 10): PressureGrid {
  const values: number[] = [];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) values.push(1000 + (x / (width - 1)) * 20);
  }
  return { width, height, values, bounds: [-80, 8, -70, 10] };
}

describe('niceThresholds', () => {
  it('puts levels on the interval inside the data range', () => {
    expect(niceThresholds(ramp(), 4)).toEqual([1000, 1004, 1008, 1012, 1016, 1020]);
  });

  it('is not confused by non-finite values', () => {
    const g = ramp();
    g.values[0] = NaN;
    expect(niceThresholds(g, 5)).toEqual([1000, 1005, 1010, 1015, 1020]);
  });

  it('returns nothing for a flat or empty field', () => {
    expect(niceThresholds({ ...ramp(), values: ramp().values.map(() => 1013) }, 4)).toEqual([]);
    expect(niceThresholds({ ...ramp(), values: [] }, 4)).toEqual([]);
  });
});

describe('isobars', () => {
  it('produces one feature per level', () => {
    const out = isobars(ramp(), 4);
    expect(out.type).toBe('FeatureCollection');
    expect(out.features.map((f) => f.properties.pressure)).toEqual([1000, 1004, 1008, 1012, 1016, 1020]);
  });

  it('draws lines, not filled polygons', () => {
    const out = isobars(ramp(), 4);
    for (const f of out.features) {
      expect(f.geometry.type).toBe('MultiLineString');
      for (const line of f.geometry.coordinates) {
        expect(line.length).toBeGreaterThan(1);
      }
    }
  });

  it('places contours inside the grid bounds', () => {
    const out = isobars(ramp(), 8);
    const [w, s, e, n] = [-80, 8, -70, 10];
    for (const f of out.features) {
      for (const line of f.geometry.coordinates) {
        for (const [lon, lat] of line) {
          expect(lon).toBeGreaterThanOrEqual(w - 1e-6);
          expect(lon).toBeLessThanOrEqual(e + 1e-6);
          expect(lat).toBeGreaterThanOrEqual(s - 1e-6);
          expect(lat).toBeLessThanOrEqual(n + 1e-6);
        }
      }
    }
  });

  it('draws contours on the ground where that pressure actually is', () => {
    // The semantic test: sample the field along a contour and the reading must
    // match the contour's own level. This catches an index or axis mistake in
    // the wrapper that a shape assumption would hide.
    const grid = ramp();
    const out = isobars(grid, 4, [1010]);
    const points = out.features[0].geometry.coordinates.flat();
    expect(points.length).toBeGreaterThan(2);
    for (const [lon, lat] of points) {
      const v = sampleAt(grid, lon, lat);
      if (v === null) continue; // clamped onto the grid edge
      expect(Math.abs(v - 1010)).toBeLessThan(3);
    }
  });

  it('returns nothing when the field has no relief', () => {
    const flat = { ...ramp(), values: ramp().values.map(() => 1013) };
    expect(isobars(flat, 4).features).toEqual([]);
  });

  it('accepts explicit thresholds', () => {
    const out = isobars(ramp(), 4, [1010]);
    expect(out.features).toHaveLength(1);
    expect(out.features[0].properties.pressure).toBe(1010);
  });
});

describe('sampleAt', () => {
  const grid = ramp();

  it('reads the field where the point falls', () => {
    const west = sampleAt(grid, -79.99, 9);
    const east = sampleAt(grid, -70.0, 9);
    expect(west).toBeGreaterThanOrEqual(1000);
    expect(east).toBeLessThanOrEqual(1020);
    expect(west!).toBeLessThan(east!);
  });

  it('returns null outside the grid', () => {
    expect(sampleAt(grid, -60, 9)).toBeNull();
    expect(sampleAt(grid, -75, 40)).toBeNull();
  });

  it('returns null for a cell with no data', () => {
    const g = ramp();
    g.values[0] = NaN;
    expect(sampleAt(g, -79.99, 9.98)).toBeNull();
  });
});
