export interface Reading { value: number | null; age: number; ago?: number | null }
export interface Wind {
  apparent: Reading; direction: Reading; trueSpeed: Reading; trueDirection: Reading; gust: number | null;
}
export interface Battery {
  soc: Reading; secondary: Reading; volts: Reading; amps: Reading; power: Reading;
}
export interface Solar {
  watts: Reading; amps: Reading; yieldWh: number | null; states: string[];
  arrays: { watts: Reading; amps: Reading }[];
}
/* The POWER card's projections. Both come from this boat's own record (see
   PalomaEnergy.nightSocDrop and the consumption baseline), never from an
   assumed bank size: a value the boat has not recorded is null and renders as
   an em dash in the design's position. */
export interface Overnight { ah: number | null; sunrise: number | null; fridge: number | null }
export interface Climate {
  inside: Reading; humidity: Reading; outside: Reading; outsideHumidity: Reading; status: string;
}
export const missing: Reading = { value: null, age: 0 };
export function age(r: Reading) { return r.age === 2 ? 'vstale' : r.age === 1 ? 'stale' : ''; }
export function decimal(v: number | null, precision = 1) { return v === null ? '—' : v.toFixed(precision); }
export function signed(v: number | null, precision: number) {
  return v === null ? '—' : (v >= 0 ? '+' : '') + (precision === 0 ? Math.round(v) : v.toFixed(precision));
}
export function percent(v: number | null) { return v === null ? '—' : Math.round(v * 100) + '%'; }
/* The mockup's top-right freshness chip ("5 s"): the age of the reading in
   seconds, as the data store recorded it. Nothing to show reads as an em dash,
   the same as any other unrecorded value. */
export function ago(r: Reading) { return r.ago == null ? '—' : Math.round(r.ago) + ' s'; }
export function direction(v: number | null) {
  if (v === null) return '—';
  return ['N', 'E', 'S', 'W'][Math.round(v / 90) % 4] + ' ' + String(Math.round(v)).padStart(3, '0') + '°';
}
export interface HourBucket { g?: number; n?: number; sx?: number; sy?: number; ssS?: number; ssN?: number }
export interface Hour { hour: number; value: number | null; bearing: number | null }
export type HistoryKind = 'gust' | 'soc';
export function hours(kind: HistoryKind, buckets: Record<number, HourBucket>, now: number): Hour[] {
  const count = kind === 'gust' ? 12 : 24;
  const first = Math.floor(now / 3600000) - count + 1;
  return Array.from({ length: count }, (_, i) => {
    const hour = first + i, b = buckets[hour];
    if (kind === 'gust') return { hour, value: b?.g ?? null, bearing: b?.n && b.sx != null && b.sy != null ? Math.atan2(b.sx, b.sy) * 180 / Math.PI : null };
    const mean = b?.ssN && b.ssS != null ? b.ssS / b.ssN : null;
    return { hour, value: mean !== null && mean <= 1 ? mean * 100 : mean, bearing: null };
  });
}
export function range(kind: HistoryKind, history: Hour[]) {
  const values = history.flatMap(row => row.value === null ? [] : [row.value]);
  if (kind === 'gust') return { bottom: 0, top: Math.max(5, Math.ceil(Math.max(0, ...values) / 5) * 5) };
  if (!values.length) return null;
  const lo = Math.min(...values), hi = Math.max(...values), span = Math.max(5, hi - lo);
  const bottom = Math.max(0, Math.min(95, Math.floor((lo - span * 0.25) / 5) * 5));
  return { bottom, top: Math.max(bottom + 5, Math.min(100, Math.ceil(hi / 5) * 5)) };
}
export interface Vessel {
  name: string; mmsi: string | number | null; type: string | null; callsign: string | null;
  length: number | null; beam: number | null; draft: number | null; airDraft: number | null;
  waterline: number | null; bow: number | null; chain: number | null;
}
export interface AisDetails {
  title: string; meta: string; range: string | null; bearing: number | null; speedKn: number | null; course: number | null;
}
