import { describe, expect, it } from 'vitest';
import { advect, gridPosition, outside, sample, spawn, windAt, windVector } from './particles';

const BOUNDS: [number, number, number, number] = [-85, 4, -70, 12];
const grid = (width: number, height: number, fill: number, direction?: number) => ({
  width,
  height,
  values: Array.from({ length: width * height }, () => fill),
  directions: direction === undefined ? undefined : Array.from({ length: width * height }, () => direction)
});

describe('wind particles', () => {
  it('maps the south-west corner to cell zero and the north-east to the last', () => {
    expect(gridPosition(BOUNDS, 3, 3, -85, 4)).toEqual({ x: 0, y: 0 });
    expect(gridPosition(BOUNDS, 3, 3, -70, 12)).toEqual({ x: 2, y: 2 });
  });

  it('samples a uniform field as that value anywhere', () => {
    const values = Array.from({ length: 16 }, () => 12);
    expect(sample(values, 4, 4, 1.5, 2.25)).toBeCloseTo(12);
  });

  it('interpolates between cells rather than snapping', () => {
    const values = [0, 10, 0, 10, 0, 10, 0, 10, 0, 10, 0, 10, 0, 10, 0, 10];
    expect(sample(values, 4, 4, 0.5, 0)).toBeCloseTo(5);
    expect(sample(values, 4, 4, 1, 0)).toBeCloseTo(10);
  });

  it('returns null when a corner has no reading', () => {
    const values = [null, 10, 10, 10];
    expect(sample(values, 2, 2, 0.5, 0.5)).toBeNull();
  });

  it('points the vector opposite the bearing the wind comes from', () => {
    // wind from the east blows westward
    const east = windVector(10, 90);
    expect(east.u).toBeCloseTo(-10);
    expect(east.v).toBeCloseTo(0);
    // wind from the south blows northward
    const south = windVector(10, 180);
    expect(south.v).toBeCloseTo(10);
  });

  it('moves a point downwind at one knot for one hour by a nautical mile', () => {
    const [lon, lat] = advect(-80, 10, { u: 0, v: 1 }, 3600);
    expect(lat - 10).toBeCloseTo(1 / 60, 5);
    expect(lon).toBeCloseTo(-80, 6);
  });

  it('samples the field only when it carries a direction', () => {
    expect(windAt(grid(4, 4, 10), BOUNDS, -80, 8)).toBeNull();
    const withDir = windAt(grid(4, 4, 10, 90), BOUNDS, -80, 8);
    expect(withDir?.u).toBeCloseTo(-10, 3);
  });

  it('knows when a particle has left the field', () => {
    expect(outside(BOUNDS, -80, 8)).toBe(false);
    expect(outside(BOUNDS, -90, 8)).toBe(true);
  });

  it('spawns inside the bounds', () => {
    const [lon, lat] = spawn(BOUNDS, () => 0.5);
    expect(lon).toBeCloseTo(-77.5);
    expect(lat).toBeCloseTo(8);
  });
});
