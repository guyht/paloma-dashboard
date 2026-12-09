import { beforeEach, describe, expect, it, vi } from 'vitest';

// The client caches in localStorage; node has none.
const store = new Map<string, string>();
(globalThis as unknown as { localStorage: Storage }).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
  clear: () => store.clear(),
  key: () => null,
  length: 0
} as Storage;

import { cachedPredictions, fetchPredictions } from './client';

const NOW = Date.UTC(2026, 11, 8, 12, 0, 0);
const HOUR = 3_600_000;
const AT = { lat: 9.3631, lon: -79.9021 };

const NEAR = { id: 'pa/balboa', name: 'Balboa', latitude: 8.95, longitude: -79.56, predictions: true, timezone: 'America/Panama', attribution: 'OpenWaters' };
const FAR = { id: 'us/miami', name: 'Miami', latitude: 25.77, longitude: -80.19, predictions: true, timezone: 'America/New_York', attribution: 'OpenWaters' };

function rows() {
  const out = [];
  for (let i = 0; i <= 96 * 4; i++) out.push({ time: new Date(NOW - 24 * HOUR + i * 15 * 60_000).toISOString(), level: 1 + Math.sin(i / 8) });
  return out;
}
const timelineDoc = (station: unknown) => ({ station, units: 'meters', datum: 'MLLW', timeline: rows() });
const extremesDoc = (station: unknown) => ({
  station, units: 'meters', datum: 'MLLW',
  extremes: [0, 1].map((k) => ({ time: new Date(NOW + (k + 1) * 6 * HOUR).toISOString(), level: 1 + k * 0.2, high: k % 2 === 0, low: k % 2 === 1 }))
});

const json = (body: unknown) => ({ ok: true, json: async () => body }) as unknown as Response;

function fetcher(map: Record<string, unknown>) {
  return vi.fn(async (url: string) => {
    for (const [needle, body] of Object.entries(map)) if (url.includes(needle)) return json(body);
    return { ok: false, json: async () => ({}) } as unknown as Response;
  });
}

beforeEach(() => store.clear());

describe('fetchPredictions', () => {
  it('searches, then fetches timeline and extremes for the nearest station', async () => {
    const f = fetcher({
      '/stations?': [FAR, NEAR],
      '/pa/balboa/timeline': timelineDoc(NEAR),
      '/pa/balboa/extremes': extremesDoc(NEAR)
    });
    const p = await fetchPredictions(AT, NOW, f as never);
    expect(p?.station.name).toBe('Balboa');
    expect(p?.events).toHaveLength(2);
    expect(f.mock.calls.some(([u]) => String(u).includes('maxDistance=100'))).toBe(true);
  });

  it('falls through to the next station when the first yields nothing valid', async () => {
    const brokenExtremes = { ...extremesDoc(NEAR), datum: 'LAT' };
    const f = fetcher({
      '/stations?': [NEAR],
      '/pa/balboa/timeline': timelineDoc(NEAR),
      '/pa/balboa/extremes': brokenExtremes
    });
    expect(await fetchPredictions(AT, NOW, f as never)).toBeNull();
  });

  it('returns null when no station is within range', async () => {
    const f = fetcher({ '/stations?': [FAR] });
    expect(await fetchPredictions(AT, NOW, f as never)).toBeNull();
  });

  it('serves a cache written by an earlier successful fetch when the network dies', async () => {
    const online = fetcher({
      '/stations?': [NEAR],
      '/pa/balboa/timeline': timelineDoc(NEAR),
      '/pa/balboa/extremes': extremesDoc(NEAR)
    });
    await fetchPredictions(AT, NOW, online as never);
    expect(cachedPredictions(AT, NOW)).not.toBeNull();

    const offline = vi.fn(async () => { throw new Error('offline'); });
    const p = await fetchPredictions(AT, NOW + HOUR, offline as never);
    expect(p?.station.name).toBe('Balboa');
  });
});
