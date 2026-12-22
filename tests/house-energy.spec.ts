import { test, expect } from '@playwright/test';
import {
  analyseEnergy,
  houseLoad,
  panamaMidnight,
  solarPath,
  dcPath,
  inverterPath,
} from '../src/house-energy';

test('Panama energy forecast uses synchronized DC and inverter loads and excludes gaps', () => {
  const midnight = Date.parse('2026-12-10T05:00:00Z');
  expect(panamaMidnight(midnight - 1)).toBe(midnight - 86400000);
  expect(houseLoad(100, 500)).toBe(100);
  expect(houseLoad(100, undefined)).toBeUndefined();
  const interval = 300000;
  const rows = Array.from({ length: 432 }, (_, i) => ({
    time: midnight - 86400000 + i * interval,
    readings: { [solarPath]: 300, [dcPath]: 100, [inverterPath]: -400 },
  }));
  const now = midnight + 43200000;
  const result = analyseEnergy(rows, now, interval);
  expect(result.average).toEqual({ daytime: 8, night: 4, consumption: 12 });
  expect(result.predicted).toBeCloseTo(7.2);
  expect(result.balance).toBeCloseTo(-4.8);
  expect(analyseEnergy(rows.slice(30), now, interval).balance).toBeUndefined();
});
