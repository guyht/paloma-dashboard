import { observation } from './observation-cache';
import type { ObservationLayer, ObservationFrame } from './observations';
import type { Point } from './traffic';

export const strikeWindowMs = 15 * 60_000;
export interface Strike {
  position: Point;
  time: number;
}
export async function loadStrikes(
  layer: ObservationLayer,
  frame: ObservationFrame,
  signal: AbortSignal,
) {
  const response = observation(frame.url, String(frame.valid)) ?? await fetch(frame.url, { signal, cache: 'no-store' });
  if (!response.ok) throw Error('Strike feed unavailable');
  const { points } = await response.json();
  if (!Array.isArray(points) || points.length > 3000)
    throw Error('Invalid strike frame');
  const [west, south, east, north] = layer.bounds;
  return points.map((row): Strike => {
    if (!Array.isArray(row) || row.length !== 3 || typeof row[2] !== 'string')
      throw Error('Invalid strike');
    const [lon, lat] = row;
    const time = Date.parse(row[2]);
    const unwrapped = lon < west ? lon + 360 : lon;
    if (
      ![lon, lat, time].every(Number.isFinite) ||
      lon < -180 ||
      lon > 180 ||
      unwrapped < west ||
      unwrapped > east ||
      lat < south ||
      lat > north ||
      time > frame.valid ||
      time < frame.valid - strikeWindowMs
    )
      throw Error('Strike outside observation frame');
    return { position: [lon, lat], time };
  });
}
