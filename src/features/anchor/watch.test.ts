import { describe, expect, it } from 'vitest';
import { bearing, distance, type LatLon } from '../../lib/geo/distance';
import { AnchorWatch } from './watch';

const at = (latitude: number, longitude: number): LatLon => ({ latitude, longitude });
const PANAMA = at(9.3631, -79.9021);

describe('distance', () => {
  it('is zero for the same point', () => {
    expect(distance(PANAMA, PANAMA)).toBe(0);
  });

  it('matches a known great-circle span', () => {
    // one degree of latitude is ~111.19 km anywhere on the sphere
    expect(distance(at(0, 0), at(1, 0))).toBeCloseTo(111_195, -2);
  });

  it('is symmetric', () => {
    const a = at(9.36, -79.90);
    const b = at(9.37, -79.89);
    expect(distance(a, b)).toBeCloseTo(distance(b, a), 6);
  });

  it('grows with longitudes at the equator but not at the pole', () => {
    expect(distance(at(0, 0), at(0, 1))).toBeGreaterThan(100_000);
    expect(distance(at(89.9, 0), at(89.9, 1))).toBeLessThan(1_000);
  });
});

describe('bearing', () => {
  it('is north for a meridian', () => {
    expect(bearing(at(0, 0), at(1, 0))).toBeCloseTo(0, 6);
  });

  it('is east for a parallel', () => {
    expect(bearing(at(0, 0), at(0, 1))).toBeCloseTo(Math.PI / 2, 6);
  });

  it('always returns a positive angle', () => {
    const b = bearing(at(0, 0), at(-1, -1));
    expect(b).toBeGreaterThan(0);
    expect(b).toBeLessThan(2 * Math.PI);
  });
});

describe('AnchorWatch', () => {
  const metresNorth = (base: LatLon, m: number): LatLon =>
    at(base.latitude + m / 111_195, base.longitude);

  it('starts idle and arms at the boat', () => {
    const w = new AnchorWatch();
    expect(w.state).toBe('idle');
    w.arm(PANAMA, 40);
    expect(w.state).toBe('armed');
    expect(w.snapshot.fromAnchor).toBe(0);
    expect(w.snapshot.toBoundary).toBe(40);
  });

  it('alarms when the boat leaves the radius and clears when it returns', () => {
    const w = new AnchorWatch();
    w.arm(PANAMA, 40);
    expect(w.update(metresNorth(PANAMA, 10))).toBe(false);
    expect(w.state).toBe('armed');
    expect(w.update(metresNorth(PANAMA, 60))).toBe(true);
    expect(w.state).toBe('alarm');
    expect(w.update(metresNorth(PANAMA, 5))).toBe(true);
    expect(w.state).toBe('armed');
  });

  it('reports distance to the boundary, never negative', () => {
    const w = new AnchorWatch();
    w.arm(PANAMA, 40);
    w.update(metresNorth(PANAMA, 55));
    expect(w.snapshot.toBoundary).toBe(0);
  });

  it('tracks the furthest the boat has been', () => {
    const w = new AnchorWatch();
    w.arm(PANAMA, 40);
    w.update(metresNorth(PANAMA, 30));
    w.update(metresNorth(PANAMA, 12));
    expect(w.snapshot.maxFromAnchor).toBeCloseTo(30, 0);
  });

  it('raises the alarm when the radius is shrunk below the current distance', () => {
    const w = new AnchorWatch();
    w.arm(PANAMA, 60);
    w.update(metresNorth(PANAMA, 30));
    expect(w.state).toBe('armed');
    w.setRadius(20);
    expect(w.state).toBe('alarm');
  });

  it('has no drift until the window holds two samples', () => {
    const w = new AnchorWatch();
    w.arm(PANAMA, 40);
    expect(w.snapshot.drift).toBeNull();
    w.update(metresNorth(PANAMA, 5), null, Date.now());
    expect(w.snapshot.drift).toBeGreaterThan(0);
  });

  it('disarms cleanly', () => {
    const w = new AnchorWatch();
    w.arm(PANAMA, 40);
    w.update(metresNorth(PANAMA, 10));
    w.disarm();
    expect(w.state).toBe('idle');
    expect(w.snapshot.anchor).toBeNull();
    expect(w.snapshot.maxFromAnchor).toBeNull();
  });

  it('ignores positions while idle', () => {
    const w = new AnchorWatch();
    expect(w.update(metresNorth(PANAMA, 10))).toBe(false);
    expect(w.state).toBe('idle');
  });
});

describe('AnchorWatch swing', () => {
  const at = (latitude: number, longitude: number) => ({ latitude, longitude });

  it('is null until there is a track', () => {
    const w = new AnchorWatch();
    w.arm(PANAMA, 40);
    expect(w.snapshot.swing).toBeNull();
  });

  it('reports the arc the boat has covered, not just start to end', () => {
    const w = new AnchorWatch();
    w.arm(PANAMA, 60);
    // swing north, then back through east to south-east
    w.update(at(PANAMA.latitude + 30 / 111_195, PANAMA.longitude));
    w.update(at(PANAMA.latitude, PANAMA.longitude + 30 / 111_195));
    w.update(at(PANAMA.latitude - 30 / 111_195, PANAMA.longitude - 30 / 111_195));
    const swing = w.snapshot.swing;
    expect(swing).not.toBeNull();
    expect(swing!).toBeGreaterThan(90);
    expect(swing!).toBeLessThanOrEqual(180);
  });
});
