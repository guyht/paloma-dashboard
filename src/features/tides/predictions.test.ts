import { describe, expect, it } from 'vitest';
import { normalise } from './predictions';

const NOW = Date.UTC(2026, 11, 8, 12, 0, 0);
const HOUR = 3_600_000;
const BOAT = { lat: 9.3631, lon: -79.9021 };
const STATION = { id: 'pa/balboa', name: 'Balboa', latitude: 8.95, longitude: -79.56, predictions: true, timezone: 'America/Panama', attribution: 'OpenWaters' };

/** A 96-hour timeline at 15-minute steps, starting 24 h before now. */
function timeline() {
  const rows = [];
  for (let i = 0; i <= 96 * 4; i++) {
    rows.push({ time: new Date(NOW - 24 * HOUR + i * 15 * 60_000).toISOString(), level: 1 + Math.sin(i / 8) });
  }
  return rows;
}

function extremes() {
  return [0, 1, 2].map((k) => ({
    time: new Date(NOW + (k + 1) * 6 * HOUR).toISOString(),
    level: 1 + k * 0.1,
    high: k % 2 === 0,
    low: k % 2 === 1
  }));
}

const doc = () => ({ station: STATION, units: 'meters', datum: 'MLLW', timeline: timeline() });
const ext = () => ({ station: STATION, units: 'meters', datum: 'MLLW', extremes: extremes() });

describe('normalise', () => {
  it('accepts a consistent pair and reports coverage', () => {
    const p = normalise(doc(), ext(), BOAT, NOW, NOW);
    expect(p?.station.name).toBe('Balboa');
    expect(p?.events).toHaveLength(3);
    expect(p!.remainingHours).toBeGreaterThan(70);
  });

  it('refuses documents about different stations', () => {
    const other = { ...ext(), station: { ...STATION, id: 'pa/colon' } };
    expect(normalise(doc(), other, BOAT, NOW, NOW)).toBeNull();
  });

  it('refuses mismatched datum, units or a remote station', () => {
    expect(normalise(doc(), { ...ext(), datum: 'LAT' }, BOAT, NOW, NOW)).toBeNull();
    expect(normalise(doc(), { ...ext(), units: 'feet' }, BOAT, NOW, NOW)).toBeNull();
    const far = { ...STATION, latitude: 25.77, longitude: -80.19 };
    expect(normalise({ ...doc(), station: far }, { ...ext(), station: far }, BOAT, NOW, NOW)).toBeNull();
  });

  it('refuses a gap it would otherwise interpolate across', () => {
    const d = doc();
    d.timeline = d.timeline.filter((_, i) => i !== 40 && i !== 41); // 45 min hole
    expect(normalise(d, ext(), BOAT, NOW, NOW)).toBeNull();
  });

  it('refuses a table that does not reach far enough ahead', () => {
    const d = doc();
    d.timeline = d.timeline.slice(0, 40); // ends before now + 72 h
    expect(normalise(d, ext(), BOAT, NOW, NOW)).toBeNull();
  });

  it('relaxes the horizon to 24 h only for cached tables', () => {
    const d = doc();
    d.timeline = d.timeline.slice(0, 4 * 54); // ends ~30 h ahead: enough cached, not fresh
    expect(normalise(d, ext(), BOAT, NOW, NOW)).toBeNull();
    expect(normalise(d, ext(), BOAT, NOW, NOW, true)).not.toBeNull();
  });

  it('rejects a table that ends exactly at the 72 h boundary', () => {
    // The API serves 78 h ahead; a table ending precisely 72 h out is a
    // fraction short by the time it is measured, and is refused. Found with a
    // boundary-perfect mock that made the band say 'no data'.
    const d = doc();
    const keep = 4 * (24 + 72) + 1; // -24h .. +72h exactly
    d.timeline = d.timeline.slice(0, keep);

    // At the same instant it just passes; a millisecond later the same table is
    // short of 72 h ahead and is refused. That is why a boundary-perfect mock
    // made the live band say 'no data'.
    expect(normalise(d, ext(), BOAT, NOW, NOW)).not.toBeNull();
    expect(normalise(d, ext(), BOAT, NOW + 1, NOW)).toBeNull();
  });

  it('refuses a stale fetch', () => {
    expect(normalise(doc(), ext(), BOAT, NOW, NOW - 73 * HOUR)).toBeNull();
  });
});
