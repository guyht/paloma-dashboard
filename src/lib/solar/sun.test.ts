import { describe, expect, it } from 'vitest';
import { ampHoursUntilSunrise, hoursUntilSunrise } from './sun';

const PANAMA = { lat: 9.37, lon: -79.9 };

describe('hoursUntilSunrise', () => {
  it('returns a positive span under a day at night', () => {
    const at = new Date('2026-12-09T03:00:00Z');
    const h = hoursUntilSunrise(PANAMA.lat, PANAMA.lon, at);
    expect(h).toBeGreaterThan(0);
    expect(h).toBeLessThanOrEqual(12);
  });

  it('never exceeds a day', () => {
    const at = new Date('2026-12-09T12:00:00Z');
    const h = hoursUntilSunrise(PANAMA.lat, PANAMA.lon, at);
    expect(h === null || (h > 0 && h <= 24)).toBe(true);
  });

  it('returns null where the sun does not rise (polar winter)', () => {
    const at = new Date('2026-12-21T12:00:00Z');
    expect(hoursUntilSunrise(78, 15, at)).toBeNull();
  });
});

describe('ampHoursUntilSunrise', () => {
  it('multiplies draw by hours', () => {
    expect(ampHoursUntilSunrise(5, 10)).toBeCloseTo(50);
  });

  it('treats charging as no removal', () => {
    expect(ampHoursUntilSunrise(-20, 10)).toBe(0);
  });

  it('is null without both inputs', () => {
    expect(ampHoursUntilSunrise(null, 10)).toBeNull();
    expect(ampHoursUntilSunrise(5, null)).toBeNull();
  });
});
