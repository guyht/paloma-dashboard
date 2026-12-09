/**
 * Display units.
 *
 * Signal K stores SI; the helm shows what the crew reads. Kept in one store so
 * the rail, the band and the pages cannot disagree about whether "18" means
 * knots or km/h.
 */

const KEY = 'paloma-units-v1';

export type SpeedUnit = 'kn' | 'kmh' | 'mps';
export type DepthUnit = 'm' | 'ft';

interface Units {
  speed: SpeedUnit;
  depth: DepthUnit;
}

function load(): Units {
  try {
    const raw = localStorage.getItem(KEY);
    const parsed = raw ? (JSON.parse(raw) as Partial<Units>) : {};
    return {
      speed: parsed.speed === 'kmh' || parsed.speed === 'mps' ? parsed.speed : 'kn',
      depth: parsed.depth === 'ft' ? 'ft' : 'm'
    };
  } catch {
    return { speed: 'kn', depth: 'm' };
  }
}

export const units = $state<Units>(load());

export function setUnits(next: Partial<Units>) {
  Object.assign(units, next);
  try {
    localStorage.setItem(KEY, JSON.stringify({ speed: units.speed, depth: units.depth }));
  } catch {
    /* a disabled store must not break the helm */
  }
}

const KN_PER_MS = 1.9438444924406;

/** m/s (Signal K) to the chosen speed unit, as a number. */
export function speedValue(ms: number | null): number | null {
  if (ms === null || !Number.isFinite(ms)) return null;
  if (units.speed === 'kmh') return ms * 3.6;
  if (units.speed === 'mps') return ms;
  return ms * KN_PER_MS;
}

export function speedUnit(): string {
  return units.speed === 'kmh' ? 'km/h' : units.speed === 'mps' ? 'm/s' : 'kn';
}

/** Metres to the chosen depth unit, as a number. */
export function depthValue(m: number | null): number | null {
  if (m === null || !Number.isFinite(m)) return null;
  return units.depth === 'ft' ? m * 3.280839895 : m;
}

export function depthUnit(): string {
  return units.depth;
}

/** Metres to the chosen depth unit, but always labelled in metres (tide/band). */
export function withUnit(value: number | null, digits: number, unit: string): string {
  return value === null ? '—' : `${value.toFixed(digits)} ${unit}`;
}
