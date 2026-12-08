/* `seconds` is the true age of the reading: the design's rail cards print it in
   the header's right-hand slot ("9 s"). `age` is the coarse stale tier that
   drives the grey/grey-red colouring; the two are different questions. */
export interface Reading { value: number | null; age: number; seconds?: number | null }
export interface Wind {
  apparent: Reading; direction: Reading; trueSpeed: Reading; trueDirection: Reading; gust: number | null;
  /** Apparent wind angle relative to the bow, signed degrees: + is starboard. */
  apparentAngle: Reading;
}
/** Course over ground, and what it is worth: SOG, and VMG toward the target. */
export interface Course {
  cog: Reading; sog: Reading; vmg: Reading;
}
export interface Battery {
  soc: Reading; secondary: Reading; volts: Reading; amps: Reading; power: Reading;
}
export interface Solar {
  watts: Reading; amps: Reading; yieldWh: number | null; states: string[];
  arrays: { watts: Reading; amps: Reading }[];
}
/* CLIMATE: the design's three ambient readings — air temperature, sea-water
   temperature and relative humidity — not the old inside/outside pair. */
/* The POWER card's projections. Both come from this boat's own record (see
   PalomaEnergy.nightSocDrop and the consumption baseline), never from an
   assumed bank size: a value the boat has not recorded is null and renders as
   an em dash in the design's position. */
export interface Overnight { ah: number | null; sunrise: number | null; fridge: number | null }
export interface Climate {
  air: Reading; water: Reading; humidity: Reading; status: string;
}
/* NEXT WAYPOINT: where the active course (or the local mark) is sending us.
   `following` is the leg after it, when the server course has one. */
export interface Waypoint {
  name: string; distance: number | null; bearing: number | null; eta: number | null;
  following: { name: string; distance: number } | null; age: number; seconds?: number;
}
export const missing: Reading = { value: null, age: 0, seconds: null };
export function age(r: Reading) { return r.age === 2 ? 'vstale' : r.age === 1 ? 'stale' : ''; }
/** The rail's age label: the mockup's "3 s" where the card knows the timestamp,
 *  and the staleness word where it does not. It never invents seconds. The
 *  header slot is blank — not a confident zero — when there is no reading. */
export function ageText(r: Reading) {
  if (r.value === null) return '';
  if (r.seconds == null || !Number.isFinite(r.seconds)) return r.age === 2 ? 'OLD' : r.age === 1 ? 'LATE' : '';
  const s = Math.max(0, Math.round(r.seconds));
  if (s < 120) return s + ' s';
  const m = Math.round(s / 60);
  return m < 100 ? m + ' m' : Math.round(m / 60) + ' h';
}
export function decimal(v: number | null, precision = 1) { return v === null ? '—' : v.toFixed(precision); }
export function signed(v: number | null, precision: number) {
  return v === null ? '—' : (v >= 0 ? '+' : '') + (precision === 0 ? Math.round(v) : v.toFixed(precision));
}
export function percent(v: number | null) { return v === null ? '—' : Math.round(v * 100) + '%'; }
export function direction(v: number | null) {
  if (v === null) return '—';
  return ['N', 'E', 'S', 'W'][Math.round(v / 90) % 4] + ' ' + String(Math.round(v)).padStart(3, '0') + '°';
}
export interface HourBucket { g?: number; n?: number; sx?: number; sy?: number; ssS?: number; ssN?: number; ps?: number; pn?: number }
export interface Hour { hour: number; value: number | null; bearing: number | null }
export type HistoryKind = 'gust' | 'soc' | 'sog';
export function hours(kind: HistoryKind, buckets: Record<number, HourBucket>, now: number): Hour[] {
  // Every rail sparkline is a 24-hour window: the design states "24 h" beside
  // the line, so the series has to be 24 hours for every kind.
  const count = 24;
  const first = Math.floor(now / 3600000) - count + 1;
  return Array.from({ length: count }, (_, i) => {
    const hour = first + i, b = buckets[hour];
    if (kind === 'sog') return { hour, value: b?.pn ? (b.ps ?? 0) / b.pn : null, bearing: null };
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
