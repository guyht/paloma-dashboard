/**
 * Tide prediction validation.
 *
 * Ported from the legacy module, whose checks are the valuable part: the API
 * returns two documents (a timeline and a list of extremes) that must agree on
 * station, datum and units, cover enough hours, and contain no gaps we would
 * later be tempted to interpolate across.
 */

import { MAX_GAP_MS, usableStation, type Position, type TideSeries } from './stations';

const HOUR = 3_600_000;

export interface TideEvent {
  t: number;
  height: number;
  kind: 'HW' | 'LW';
}

export interface Predictions {
  station: { id: string; name: string; km: number };
  datum: string;
  timezone: string;
  attribution: string;
  series: TideSeries;
  events: TideEvent[];
  fetchedAt: number;
  cached: boolean;
  coverageEnd: number;
  remainingHours: number;
}

type Doc = Record<string, unknown>;

const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
const when = (v: unknown): number => (typeof v === 'string' ? Date.parse(v) : NaN);

/**
 * Accept a pair of API documents, or null.
 *
 * `cached` relaxes the horizon to 24 h: an offline table labelled with its real
 * coverage is useful; one silently shorter than the UI's window is not.
 */
export function normalise(
  timeline: unknown,
  extremes: unknown,
  at: Position,
  now: number,
  fetchedAt: number,
  cached = false
): Predictions | null {
  if (!timeline || !extremes || typeof timeline !== 'object' || typeof extremes !== 'object') return null;
  if (!finite(now) || !finite(fetchedAt)) return null;
  if (fetchedAt > now + 60_000 || now - fetchedAt > 72 * HOUR) return null;

  const t = timeline as Doc;
  const e = extremes as Doc;

  const station = usableStation(t.station, at);
  const other = usableStation(e.station, at);
  if (!station || !other) return null;
  if (station.id !== other.id || station.lat !== other.lat || station.lon !== other.lon) return null;

  if (t.units !== 'meters' || e.units !== 'meters') return null;
  if (typeof t.datum !== 'string' || !t.datum.trim() || t.datum.length > 64) return null;
  if (t.datum !== e.datum) return null;

  const source = t.station as Doc;
  if (typeof source.timezone !== 'string' || !source.timezone) return null;
  if (typeof source.attribution !== 'string' || !source.attribution.trim()) return null;
  try {
    new Intl.DateTimeFormat('en', { timeZone: source.timezone });
  } catch {
    return null;
  }

  const rows = t.timeline;
  const events = e.extremes;
  if (!Array.isArray(rows) || rows.length < 2 || rows.length > 4096) return null;
  if (!Array.isArray(events) || !events.length || events.length > 512) return null;

  const series: TideSeries = [];
  let previous = -Infinity;
  for (const row of rows) {
    const r = row as Doc;
    const at_ = when(r?.time);
    const h = r?.level;
    if (!finite(at_) || !finite(h) || at_ <= previous) return null;
    if (series.length && at_ - previous > MAX_GAP_MS) return null;
    series.push([at_, h as number]);
    previous = at_;
  }

  const coverageEnd = series[series.length - 1][0];
  if (series[0][0] > now - HOUR) return null;
  if (coverageEnd < now + (cached ? 24 : 72) * HOUR) return null;

  const out: TideEvent[] = [];
  previous = -Infinity;
  for (const event of events) {
    const ev = event as Doc;
    const et = when(ev?.time);
    const eh = ev?.level;
    if (!finite(et) || !finite(eh) || et <= previous) return null;
    if (typeof ev.high !== 'boolean' || typeof ev.low !== 'boolean' || ev.high === ev.low) return null;
    if (et < series[0][0] || et > coverageEnd) return null;
    out.push({ t: et, height: eh as number, kind: ev.high ? 'HW' : 'LW' });
    previous = et;
  }

  return {
    station: { id: station.id, name: station.name, km: station.km },
    datum: t.datum,
    timezone: source.timezone,
    attribution: source.attribution,
    series,
    events: out,
    fetchedAt,
    cached,
    coverageEnd,
    remainingHours: (coverageEnd - now) / HOUR
  };
}
