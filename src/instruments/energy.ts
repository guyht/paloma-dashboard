import type { Reading } from './readings';

export interface Average {
  complete?: boolean; days: number; coverage: number; dayCoverage: number; nightCoverage: number;
  dayKWh: number | null; nightKWh: number | null; totalKWh: number | null;
}
export interface Energy {
  solar: Reading; load: Reading; busy: boolean;
  analysis: {
    today: { productionKWh: number | null; recordedProductionKWh: number | null; productionCoverage: number; productionSource: string } | null;
    forecast: { balanceKWh: number; productionKWh: number; baselineKWh: number; sampleDays: number } | null;
    averages: { one: Average; seven: Average };
  } | null;
}
export function energyNumber(value: number | null | undefined) {
  return value != null && Number.isFinite(value) ? value.toFixed(1) : '—';
}
