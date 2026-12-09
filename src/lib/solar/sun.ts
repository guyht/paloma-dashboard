// suncalc is CommonJS: under ESM the default export is the module object on
// some bundlers and absent on others, so take whichever exists.
import * as SunCalcModule from 'suncalc';

const SunCalc = ((SunCalcModule as unknown as { default?: typeof SunCalcModule }).default ?? SunCalcModule) as typeof SunCalcModule;

/**
 * Hours until the next sunrise, for the "Ah tonight" estimate.
 *
 * Delegated to suncalc rather than hand-rolled trigonometry: the boat is often
 * at a latitude where the naive formula and the correct one disagree, and the
 * battery estimate is only as good as this number.
 */
export function hoursUntilSunrise(lat: number, lon: number, at: Date): number | null {
  const next = SunCalc.getTimes(new Date(at.getTime() + 86_400_000), lat, lon).sunrise;
  if (!(next instanceof Date) || Number.isNaN(next.getTime())) return null;
  const hours = (next.getTime() - at.getTime()) / 3_600_000;
  return hours > 0 && hours <= 24 ? hours : null;
}

/** Charge removed overnight at a given draw, in amp-hours. */
export function ampHoursUntilSunrise(drawA: number | null, hours: number | null): number | null {
  if (drawA === null || hours === null || !Number.isFinite(drawA)) return null;
  return Math.max(0, drawA) * hours;
}
