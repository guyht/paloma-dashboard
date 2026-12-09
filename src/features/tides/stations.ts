/**
 * Tide station selection and prediction lookup.
 *
 * Ported rules from the legacy tides module, which matter more than the HTTP:
 *  - a station is usable only if it publishes predictions and has a real fix
 *  - it must be within 100 km of the boat, or the prediction would be someone
 *    else's water
 *  - a gap longer than 30 minutes is a gap, never an interpolation
 *  - nothing is extrapolated past the end of the series
 */

export interface Position {
  lat: number;
  lon: number;
}

export interface Station {
  id: string;
  name: string;
  lat: number;
  lon: number;
  predictions: boolean;
}

export const MAX_STATION_KM = 100;
export const MAX_GAP_MS = 30 * 60_000;

const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
const RAD = Math.PI / 180;

export function distanceKm(a: Position, b: Position): number {
  const dLat = (b.lat - a.lat) * RAD;
  const dLon = (b.lon - a.lon) * RAD;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(Math.min(1, h)));
}

/** A station we are willing to quote from, or null with the reason implied. */
export function usableStation(raw: unknown, at: Position): (Station & { km: number }) | null {
  if (!raw || typeof raw !== 'object') return null;
  const s = raw as Record<string, unknown>;
  if (s.predictions === false) return null;
  if (typeof s.id !== 'string' || !/^[a-z0-9_-]+\/[a-zA-Z0-9_.-]+$/.test(s.id)) return null;
  if (typeof s.name !== 'string' || !s.name.trim()) return null;
  if (!finite(s.latitude) || !finite(s.longitude)) return null;
  if (Math.abs(s.latitude as number) > 90 || Math.abs(s.longitude as number) > 180) return null;

  const km = distanceKm(at, { lat: s.latitude as number, lon: s.longitude as number });
  if (km > MAX_STATION_KM) return null;

  return {
    id: s.id,
    name: s.name,
    lat: s.latitude as number,
    lon: s.longitude as number,
    predictions: s.predictions !== false,
    km
  };
}

/** Nearest usable station from a list, or null when none is close enough. */
export function pickStation(raw: unknown[], at: Position): (Station & { km: number }) | null {
  const usable = raw.map((s) => usableStation(s, at)).filter((s): s is Station & { km: number } => s !== null);
  if (!usable.length) return null;
  return usable.sort((a, b) => a.km - b.km)[0];
}

export type TideSeries = Array<[number, number]>; // [epoch ms, height]

/**
 * Height at a time: linear between two readings that are close enough to each
 * other, otherwise null. Extrapolation is deliberately not offered — a tide
 * table ends, and so should this.
 */
export function heightAt(series: TideSeries, at: number): number | null {
  if (!Array.isArray(series) || series.length < 2) return null;
  if (!finite(at)) return null;
  if (at < series[0][0] || at > series[series.length - 1][0]) return null;

  for (let i = 0; i < series.length - 1; i++) {
    const [t0, h0] = series[i];
    const [t1, h1] = series[i + 1];
    if (at >= t0 && at <= t1) {
      if (t1 - t0 > MAX_GAP_MS) return null; // a gap is a gap
      const f = t1 === t0 ? 0 : (at - t0) / (t1 - t0);
      return h0 + (h1 - h0) * f;
    }
  }
  return null;
}

/** The next high or low after a time, for a "next tide" line on the band. */
export function nextExtreme(series: TideSeries, at: number): { t: number; height: number; kind: 'high' | 'low' } | null {
  if (series.length < 3) return null;
  for (let i = 1; i < series.length - 1; i++) {
    const [t, h] = series[i];
    if (t <= at) continue;
    const prev = series[i - 1][1];
    const next = series[i + 1][1];
    if (h > prev && h > next) return { t, height: h, kind: 'high' };
    if (h < prev && h < next) return { t, height: h, kind: 'low' };
  }
  return null;
}
