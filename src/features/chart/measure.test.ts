import { describe, expect, it } from 'vitest';
import { formatBearing, formatNm, label, lineFeature, measure, toNm } from './Measure';

const COLON: [number, number] = [-79.9, 9.36];
const NORTH_ONE_MILE: [number, number] = [-79.9, 9.36 + 1852 / 111_195];

describe('measure', () => {
  it('measures a mile north as a mile, bearing 000', () => {
    const m = measure(COLON, NORTH_ONE_MILE);
    expect(toNm(m.metres)).toBeCloseTo(1, 1);
    expect(Math.round(m.bearing)).toBe(0);
  });

  it('measures due east as 090', () => {
    const east: [number, number] = [-79.9 + 1852 / (111_195 * Math.cos((9.36 * Math.PI) / 180)), 9.36];
    const m = measure(COLON, east);
    expect(Math.round(m.bearing)).toBe(90);
    expect(toNm(m.metres)).toBeCloseTo(1, 1);
  });

  it('is symmetric in distance, reciprocal in bearing', () => {
    const there = measure(COLON, NORTH_ONE_MILE);
    const back = measure(NORTH_ONE_MILE, COLON);
    expect(back.metres).toBeCloseTo(there.metres, 3);
    expect(Math.round(back.bearing)).toBe(180);
  });

  it('writes nautical miles at the precision a chart supports', () => {
    expect(formatNm(1852 * 2.314)).toBe('2.31 nm');
    expect(formatNm(1852 * 24.4)).toBe('24.4 nm');
  });

  it('names the cardinal with the bearing', () => {
    expect(formatBearing(208)).toBe('208° SSW');
    expect(formatBearing(0)).toBe('000° N');
    expect(formatBearing(360)).toBe('000° N');
  });

  it('labels the line the way the chart draws it', () => {
    expect(label(measure(COLON, NORTH_ONE_MILE))).toMatch(/^1\.00 nm · 000° N$/);
  });

  it('produces a GeoJSON line between the tapped points', () => {
    const f = lineFeature(measure(COLON, NORTH_ONE_MILE));
    expect(f.geometry.type).toBe('LineString');
    expect(f.geometry.coordinates).toEqual([COLON, NORTH_ONE_MILE]);
  });
});
