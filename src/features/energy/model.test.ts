import { describe, expect, it } from 'vitest';
import { asPercent, formatDuration, secondsRemaining, shuntRemaining, solarTodayKwh, sum } from './model';

describe('energy model', () => {
  it('accepts state of charge as a ratio or a percentage', () => {
    expect(asPercent(0.82)).toBeCloseTo(82);
    expect(asPercent(82)).toBe(82);
    expect(asPercent(null)).toBeNull();
  });

  it('clamps nonsense into 0..100', () => {
    expect(asPercent(-0.2)).toBe(0);
    expect(asPercent(140)).toBe(100);
  });

  it('sums what exists and reports null only when nothing does', () => {
    expect(sum([120, null, 80])).toBe(200);
    expect(sum([null, null])).toBeNull();
  });

  it('counts down only while the bank is discharging', () => {
    // negative current means discharge on this boat
    expect(secondsRemaining(-10, 600, 50)).toBe(30 * 3600);
    expect(secondsRemaining(38.7, 600, 90)).toBeNull();
  });

  it('refuses to count down from an empty bank', () => {
    expect(secondsRemaining(-10, 600, 0)).toBeNull();
  });

  it('formats durations the way a helm reads them', () => {
    expect(formatDuration(6 * 3600 + 20 * 60)).toBe('6 h 20 m');
    expect(formatDuration(45 * 60)).toBe('45 m');
    expect(formatDuration(0)).toBeNull();
    expect(formatDuration(null)).toBeNull();
  });

  it('formats the shunt field as a duration', () => {
    expect(shuntRemaining(7200)).toBe('2 h 00 m');
    expect(shuntRemaining(-1)).toBeNull();
  });

  it('reports solar for the day in kWh', () => {
    // joules: 1.8 MJ + 1.8 MJ = 1 kWh
    expect(solarTodayKwh([1_800_000, 1_800_000, null])).toBeCloseTo(1);
    expect(solarTodayKwh([null, null, null])).toBeNull();
  });
});

describe('energy units', () => {
  it('reads kelvin as celsius', async () => {
    const { toCelsius } = await import('./model');
    expect(toCelsius(304)).toBeCloseTo(30.85, 1);
    expect(toCelsius(28.4)).toBeCloseTo(28.4, 1);
    expect(toCelsius(null)).toBeNull();
  });

  it('converts joules, which is what Signal K uses', async () => {
    const { joulesToKwh, joulesToWh } = await import('./model');
    expect(joulesToKwh(3_600_000)).toBeCloseTo(1);
    expect(joulesToWh(3_600_000)).toBeCloseTo(1000);
  });
});

describe('charge units', () => {
  it('reads coulombs as amp-hours', async () => {
    const { coulombsToAh } = await import('./model');
    expect(coulombsToAh(360_000)).toBeCloseTo(100);
    expect(coulombsToAh(-360_000)).toBeCloseTo(100);
    expect(coulombsToAh(null)).toBeNull();
  });
});
