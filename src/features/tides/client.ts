/**
 * Tide client: station search then timeline + extremes, as the legacy module did.
 *
 * The fetch is injectable so the whole flow is testable without the network,
 * and the cache is what lets an offline helm keep quoting a table it already
 * has — labelled with its real remaining horizon rather than pretending to be
 * fresh.
 */

import { normalise, type Predictions } from './predictions';
import { usableStation, type Position } from './stations';

const API = 'https://api.openwaters.io/tides';
const HOUR = 3_600_000;
const CACHE_KEY = 'paloma-tides-v2';
const CACHE_LIMIT = 6;
const TIMEOUT_MS = 8000;

export type Fetcher = (url: string, init?: RequestInit) => Promise<Response>;

interface CacheEntry {
  key: string;
  timeline: unknown;
  extremes: unknown;
  fetchedAt: number;
}

async function getJson(fetcher: Fetcher, url: string): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetcher(url, { signal: controller.signal });
    if (!res.ok) throw new Error('Tides HTTP failure');
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

function readCache(): CacheEntry[] {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeCache(entries: CacheEntry[]) {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(entries.slice(0, CACHE_LIMIT)));
  } catch {
    /* a full or disabled store must not break the helm */
  }
}

/** What we already know, from a table fetched recently enough to still be honest. */
export function cachedPredictions(at: Position, now: number): Predictions | null {
  const usable = readCache()
    .filter((e) => e && Number.isFinite(e.fetchedAt) && now - e.fetchedAt <= 72 * HOUR)
    .map((e) => normalise(e.timeline, e.extremes, at, now, e.fetchedAt, true))
    .filter((p): p is Predictions => p !== null);

  if (!usable.length) return null;
  return usable.sort((a, b) => a.station.km - b.station.km || b.fetchedAt - a.fetchedAt)[0];
}

export async function fetchPredictions(
  at: Position,
  now: number,
  fetcher: Fetcher = fetch
): Promise<Predictions | null> {
  // Offline first: a table we hold beats a request that will not answer.
  const cached = cachedPredictions(at, now);
  if (cached && cached.remainingHours > 48) return cached;

  try {
    const search = `${API}/stations?latitude=${encodeURIComponent(at.lat)}&longitude=${encodeURIComponent(at.lon)}&maxResults=3&maxDistance=100`;
    const stations = await getJson(fetcher, search);
    if (!Array.isArray(stations)) throw new Error('Invalid tide station search');

    const candidates = stations
      .map((raw) => ({ raw, info: usableStation(raw, at) }))
      .filter((c): c is { raw: unknown; info: NonNullable<ReturnType<typeof usableStation>> } => c.info !== null)
      .sort((a, b) => a.info.km - b.info.km)
      .slice(0, 3);

    const start = Math.floor(now / HOUR) * HOUR - HOUR;
    const end = Math.ceil(now / HOUR) * HOUR + 78 * HOUR;
    const query = `?start=${encodeURIComponent(new Date(start).toISOString())}&end=${encodeURIComponent(new Date(end).toISOString())}&units=meters`;

    for (const candidate of candidates) {
      try {
        const path = `${API}/stations/${candidate.info.id.split('/').map(encodeURIComponent).join('/')}`;
        const [timeline, extremes] = await Promise.all([
          getJson(fetcher, `${path}/timeline${query}`),
          getJson(fetcher, `${path}/extremes${query}`)
        ]);
        const value = normalise(timeline, extremes, at, now, now, false);
        if (!value) continue;

        const entry: CacheEntry = {
          key: [value.station.id, value.datum, start, end].join('|'),
          timeline,
          extremes,
          fetchedAt: now
        };
        writeCache([entry, ...readCache().filter((e) => e?.key !== entry.key)]);
        return value;
      } catch {
        continue; // try the next station rather than fail the whole screen
      }
    }
  } catch {
    /* fall through to cache */
  }

  return cached;
}
