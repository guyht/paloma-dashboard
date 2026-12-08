/** Signal K selections and SI conversions have already been applied by the dashboard. */
export interface DepthReading {
  belowKeel: number | null;
  waterline: number | null;
  keel: number | null;
  bow: number | null;
  waterCelsius: number | null;
  /** Shallowest sounding of the last hour, for the card's "min 1 h" line. */
  min1h?: number | null;
  /** Seconds since the sounder last reported, for the card's age label. */
  seconds?: number | null;
  depthAge: 0 | 1 | 2;
  temperatureAge: 0 | 1 | 2;
}

interface HourBucket { ds: number; dn: number }
export interface DepthHour { hour: number; mean: number | null }

export function depthHistory(buckets: Record<number, HourBucket>, now: number): DepthHour[] {
  const lastHour = Math.floor(now / 3_600_000);
  return Array.from({ length: 24 }, (_, i) => {
    const hour = lastHour - 23 + i;
    const bucket = buckets[hour];
    return { hour, mean: bucket?.dn > 0 ? bucket.ds / bucket.dn : null };
  });
}

export function depthRange(history: DepthHour[]) {
  const values = history.flatMap(row => row.mean === null ? [] : [row.mean]);
  if (!values.length) return null;
  const low = Math.min(...values), high = Math.max(...values);
  const bottom = Math.floor(low - Math.max(2, high - low) * 0.25);
  return { bottom, top: Math.max(Math.ceil(high), bottom + 2) };
}

export function formatSubDepth(value: number | null) {
  return value === null ? '—' : value.toFixed(value > 0 && value < 100 ? 1 : 0);
}
