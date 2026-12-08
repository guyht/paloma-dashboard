/**
 * The weather time axis: a fixed −24 h…+48 h window with "now" pinned at 33 %.
 *
 * Pure functions so the SVG host and the history player cannot disagree about
 * where a timestamp sits. Ported from the behaviour the old TimeAxis established:
 * fixed window, 3 h snapping, 1 h when zoomed, play at 900 ms per step.
 */

export const PAST_HOURS = 24;
export const FUTURE_HOURS = 48;
export const WINDOW_HOURS = PAST_HOURS + FUTURE_HOURS;
/** Where "now" sits in the window: 24 of 72 hours have passed. */
export const NOW_FRACTION = PAST_HOURS / WINDOW_HOURS;
export const PLAY_STEP_MS = 900;

const HOUR = 3_600_000;

export interface AxisWindow {
  /** Milliseconds at the left edge (now − 24 h). */
  start: number;
  /** Milliseconds at the right edge (now + 48 h). */
  end: number;
  /** Milliseconds of "now", which is not the centre. */
  now: number;
}

export function windowAt(now: number): AxisWindow {
  return { start: now - PAST_HOURS * HOUR, end: now + FUTURE_HOURS * HOUR, now };
}

/** Position of a time in the window, 0..1, clamped. */
export function fractionFor(time: number, w: AxisWindow): number {
  const span = w.end - w.start;
  if (span <= 0) return 0;
  return Math.min(1, Math.max(0, (time - w.start) / span));
}

/** Inverse of fractionFor. */
export function timeFor(fraction: number, w: AxisWindow): number {
  const f = Math.min(1, Math.max(0, fraction));
  return Math.round(w.start + f * (w.end - w.start));
}

/** Clamp any time into the window. */
export function clampToWindow(time: number, w: AxisWindow): number {
  return Math.min(w.end, Math.max(w.start, time));
}

/**
 * Snap to the step grid measured from now, so steps stay on real hours rather
 * than on wherever the operator happened to tap.
 */
export function snapToStep(time: number, stepHours = 3, w?: AxisWindow, now?: number): number {
  const step = stepHours * HOUR;
  const base = now ?? w?.now ?? 0;
  const snapped = base + Math.round((time - base) / step) * step;
  return w ? clampToWindow(snapped, w) : snapped;
}

/** Step the cursor by whole hours, clamped to the window. */
export function step(time: number, hours: number, w: AxisWindow): number {
  return clampToWindow(time + hours * HOUR, w);
}

/** Hour label: −24h … now … +48h, relative to the cursor. */
export function labelFor(time: number, now: number): string {
  const deltaHours = Math.round((time - now) / HOUR);
  if (deltaHours === 0) return 'NOW';
  return `${deltaHours > 0 ? '+' : '−'}${Math.abs(deltaHours)} h`;
}

/** Is this time in the recorded past (history) rather than forecast? */
export function isRecorded(time: number, now: number): boolean {
  return time <= now;
}
