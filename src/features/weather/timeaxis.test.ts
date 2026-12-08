import { describe, expect, it } from 'vitest';
import {
  clampToWindow, fractionFor, isRecorded, labelFor, NOW_FRACTION, snapToStep, step, timeFor, windowAt
} from './timeaxis';

const NOW = Date.UTC(2026, 11, 8, 12, 0, 0);
const HOUR = 3_600_000;
const w = windowAt(NOW);

describe('windowAt', () => {
  it('spans 24 h behind and 48 h ahead', () => {
    expect(w.start).toBe(NOW - 24 * HOUR);
    expect(w.end).toBe(NOW + 48 * HOUR);
  });

  it('pins now at a third of the window, not the centre', () => {
    expect(NOW_FRACTION).toBeCloseTo(1 / 3, 6);
    expect(fractionFor(NOW, w)).toBeCloseTo(1 / 3, 6);
  });
});

describe('fractionFor / timeFor', () => {
  it('maps the edges to 0 and 1', () => {
    expect(fractionFor(w.start, w)).toBe(0);
    expect(fractionFor(w.end, w)).toBe(1);
  });

  it('round-trips', () => {
    const t = NOW + 7 * HOUR;
    expect(timeFor(fractionFor(t, w), w)).toBeCloseTo(t, -3);
  });

  it('clamps outside the window', () => {
    expect(fractionFor(w.start - 99 * HOUR, w)).toBe(0);
    expect(fractionFor(w.end + 99 * HOUR, w)).toBe(1);
  });
});

describe('snapToStep', () => {
  it('snaps to whole hours measured from now', () => {
    const t = NOW + 4.4 * HOUR;
    expect(snapToStep(t, 3, w, NOW)).toBe(NOW + 3 * HOUR);
    expect(snapToStep(NOW + 4.6 * HOUR, 3, w, NOW)).toBe(NOW + 6 * HOUR);
  });

  it('supports a finer step when zoomed', () => {
    expect(snapToStep(NOW + 1.4 * HOUR, 1, w, NOW)).toBe(NOW + 1 * HOUR);
  });

  it('never snaps outside the window', () => {
    expect(snapToStep(w.end - 0.2 * HOUR, 3, w, NOW)).toBeLessThanOrEqual(w.end);
    expect(snapToStep(w.start + 0.2 * HOUR, 3, w, NOW)).toBeGreaterThanOrEqual(w.start);
  });
});

describe('step and clamp', () => {
  it('moves by whole hours and stops at the edges', () => {
    expect(step(NOW, 3, w)).toBe(NOW + 3 * HOUR);
    expect(step(NOW, -3, w)).toBe(NOW - 3 * HOUR);
    expect(step(w.end, 3, w)).toBe(w.end);
  });

  it('clamps a stray timestamp', () => {
    expect(clampToWindow(NOW + 999 * HOUR, w)).toBe(w.end);
  });
});

describe('labels', () => {
  it('reads relative to now', () => {
    expect(labelFor(NOW, NOW)).toBe('NOW');
    expect(labelFor(NOW + 3 * HOUR, NOW)).toBe('+3 h');
    expect(labelFor(NOW - 12 * HOUR, NOW)).toBe('−12 h');
  });

  it('knows past from forecast', () => {
    expect(isRecorded(NOW - HOUR, NOW)).toBe(true);
    expect(isRecorded(NOW + HOUR, NOW)).toBe(false);
  });
});
