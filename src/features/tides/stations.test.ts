import { describe, expect, it } from 'vitest';
import { distanceKm, heightAt, nextExtreme, pickStation, usableStation } from './stations';

const BOAT = { lat: 9.3631, lon: -79.9021 };
const near = { id: 'pa/balboa', name: 'Balboa', latitude: 8.95, longitude: -79.56, predictions: true };
const far = { id: 'us/miami', name: 'Miami', latitude: 25.77, longitude: -80.19, predictions: true };

describe('distanceKm', () => {
  it('is zero for the same place', () => {
    expect(distanceKm(BOAT, BOAT)).toBe(0);
  });

  it('matches a known span', () => {
    expect(distanceKm({ lat: 0, lon: 0 }, { lat: 0, lon: 1 })).toBeCloseTo(111.19, 1);
  });
});

describe('usableStation', () => {
  it('accepts a station with predictions inside 100 km', () => {
    const s = usableStation(near, BOAT);
    expect(s?.name).toBe('Balboa');
    expect(s!.km).toBeGreaterThan(40);
    expect(s!.km).toBeLessThan(100);
  });

  it('refuses a station too far away', () => {
    expect(usableStation(far, BOAT)).toBeNull();
  });

  it('refuses a station that does not publish predictions', () => {
    expect(usableStation({ ...near, predictions: false }, BOAT)).toBeNull();
  });

  it('refuses malformed stations', () => {
    expect(usableStation({ id: 'nope', name: 'x', latitude: 9, longitude: -79 }, BOAT)).toBeNull();
    expect(usableStation({ id: 'pa/x', name: '  ', latitude: 9, longitude: -79 }, BOAT)).toBeNull();
    expect(usableStation({ id: 'pa/x', name: 'x', latitude: 500, longitude: -79 }, BOAT)).toBeNull();
    expect(usableStation(null, BOAT)).toBeNull();
  });
});

describe('pickStation', () => {
  it('takes the nearest usable station', () => {
    const also = { id: 'pa/colon', name: 'Colon', latitude: 9.36, longitude: -79.9, predictions: true };
    expect(pickStation([far, near, also], BOAT)?.name).toBe('Colon');
  });

  it('returns null when nothing is close enough', () => {
    expect(pickStation([far], BOAT)).toBeNull();
  });
});

describe('heightAt', () => {
  const T = Date.UTC(2026, 11, 8, 0, 0, 0);
  const series: Array<[number, number]> = [
    [T, 1.0],
    [T + 10 * 60_000, 1.4],
    [T + 60 * 60_000, 2.0]
  ];

  it('interpolates between close readings', () => {
    expect(heightAt(series, T + 5 * 60_000)).toBeCloseTo(1.2, 5);
  });

  it('refuses to bridge a gap longer than 30 minutes', () => {
    expect(heightAt(series, T + 30 * 60_000)).toBeNull();
  });

  it('refuses to extrapolate past the table', () => {
    expect(heightAt(series, T - 1)).toBeNull();
    expect(heightAt(series, T + 2 * 60 * 60_000)).toBeNull();
  });
});

describe('nextExtreme', () => {
  const T = Date.UTC(2026, 11, 8, 0, 0, 0);
  const series: Array<[number, number]> = [
    [T, 0.5],
    [T + 3_600_000, 2.4],
    [T + 7_200_000, 0.6],
    [T + 10_800_000, 2.2],
    [T + 14_400_000, 0.7]
  ];

  it('finds the next high after now', () => {
    expect(nextExtreme(series, T + 60_000)).toMatchObject({ kind: 'high', height: 2.4 });
  });

  it('finds the next low after a high', () => {
    expect(nextExtreme(series, T + 4_000_000)).toMatchObject({ kind: 'low', height: 0.6 });
  });

  it('returns null when the table runs out', () => {
    expect(nextExtreme(series, T + 15_000_000)).toBeNull();
  });
});
