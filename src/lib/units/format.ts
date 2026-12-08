/**
 * Unit formatting. Signal K gives SI/base units; the helm shows the units the
 * vessel is configured for. One place, tested once.
 */

export const KN_PER_MS = 1.9438444924406;

export function fmt(value: number | null, digits = 0, fallback = '—'): string {
  if (value === null || !Number.isFinite(value)) return fallback;
  return value.toFixed(digits);
}

export function msToKn(ms: number | null): number | null {
  return ms === null ? null : ms * KN_PER_MS;
}

export function fmtKn(ms: number | null, digits = 1): string {
  return fmt(msToKn(ms), digits);
}

export function fmtDeg(rad: number | null, digits = 0): string {
  if (rad === null || !Number.isFinite(rad)) return '—';
  return `${(((rad * 180) / Math.PI + 360) % 360).toFixed(digits)}°`;
}

export function fmtMetres(m: number | null, digits = 1): string {
  return fmt(m, digits);
}

export function fmtCelsius(k: number | null, digits = 1): string {
  return k === null ? '—' : `${(k - 273.15).toFixed(digits)}`;
}

/** Compass point for a bearing in radians, e.g. 0.4 → 'E'. */
const POINTS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
export function compass(rad: number | null): string {
  if (rad === null || !Number.isFinite(rad)) return '—';
  const deg = ((rad * 180) / Math.PI + 360) % 360;
  return POINTS[Math.round(deg / 45) % 8];
}

/** 12-unit compass label used next to wind readings: E 075° */
export function bearing(rad: number | null): string {
  if (rad === null || !Number.isFinite(rad)) return '—';
  const deg = ((rad * 180) / Math.PI + 360) % 360;
  return `${compass(rad)} ${deg.toFixed(0).padStart(3, '0')}°`;
}
