import { describe, expect, it } from 'vitest';
import { makeRamp, packTexture, SWELL_STOPS, WIND_STOPS } from './field';

const stops = [
  { at: 0, rgb: [0, 0, 0] as [number, number, number] },
  { at: 10, rgb: [100, 200, 50] as [number, number, number] }
];

describe('makeRamp', () => {
  const ramp = makeRamp(stops, 0, 200);

  it('is transparent where there is no reading', () => {
    expect(ramp(NaN)).toEqual([0, 0, 0, 0]);
  });

  it('returns the end colours at the stops', () => {
    expect(ramp(0)).toEqual([0, 0, 0, 0]);
    expect(ramp(10)).toEqual([100, 200, 50, 200]);
  });

  it('interpolates in between', () => {
    const [, g, , a] = ramp(5);
    expect(g).toBe(100);
    expect(a).toBe(100);
  });

  it('clamps outside the range but still tints', () => {
    expect(ramp(-5)).toEqual([0, 0, 0, 0]);
    expect(ramp(99)).toEqual([100, 200, 50, 200]);
  });

  it('insists on at least one stop', () => {
    expect(() => makeRamp([])).toThrow();
  });

  it('treats a single stop as a flat colour', () => {
    const flat = makeRamp([{ at: 5, rgb: [1, 2, 3] }], 100, 100);
    expect(flat(5)).toEqual([1, 2, 3, 100]);
  });
});

describe('packTexture', () => {
  it('writes RGBA per cell in order', () => {
    const grid = { width: 2, height: 1, values: [0, 10] };
    const bytes = packTexture(grid, makeRamp(stops, 0, 200));
    expect(bytes.length).toBe(8);
    expect(Array.from(bytes.slice(0, 4))).toEqual([0, 0, 0, 0]);
    expect(Array.from(bytes.slice(4, 8))).toEqual([100, 200, 50, 200]);
  });

  it('keeps land and gaps fully transparent', () => {
    const grid = { width: 2, height: 1, values: [NaN, 10] };
    const bytes = packTexture(grid, makeRamp(stops, 0, 200));
    expect(bytes[3]).toBe(0);
  });

  it('never writes past the end of a short values array', () => {
    const bytes = packTexture({ width: 3, height: 1, values: [5] }, makeRamp(stops, 0, 200));
    expect(bytes.length).toBe(12);
    expect(bytes[11]).toBe(0);
  });
});

describe('the layer ramps', () => {
  it('gives wind a stronger tint as speed rises', () => {
    const ramp = makeRamp(WIND_STOPS);
    expect(ramp(2)[3]).toBeLessThan(ramp(30)[3]);
  });

  it('keeps swell below a metre nearly clear', () => {
    const ramp = makeRamp(SWELL_STOPS);
    expect(ramp(0.2)[3]).toBeLessThan(60);
    expect(ramp(2.5)[3]).toBeGreaterThan(150);
  });
});
