import type { Point } from './traffic';

export interface ForecastSpot {
  name: string;
  point: Point;
}

export const maxForecastSpots = 24;
export const forecastSpotNameLength = 48;

export function sameForecastPoint(a: Point, b: Point) {
  return Math.abs(a[0] - b[0]) < 0.000001 && Math.abs(a[1] - b[1]) < 0.000001;
}

export function readForecastSpots(raw: string | null): ForecastSpot[] {
  let entries: unknown;
  try {
    entries = JSON.parse(raw ?? '[]');
  } catch {
    return [];
  }
  if (!Array.isArray(entries)) return [];
  const spots: ForecastSpot[] = [];
  for (const entry of entries.slice(0, maxForecastSpots)) {
    const name = typeof entry?.name === 'string' ? entry.name.trim().slice(0, forecastSpotNameLength) : '';
    if (!name || !Array.isArray(entry?.point)) continue;
    const [longitude, latitude] = entry.point;
    if (!Number.isFinite(longitude) || !Number.isFinite(latitude) ||
      Math.abs(longitude) > 180 || Math.abs(latitude) > 90) continue;
    const point: Point = [longitude, latitude];
    if (!spots.some(spot => sameForecastPoint(point, spot.point))) spots.push({ name, point });
  }
  return spots;
}
