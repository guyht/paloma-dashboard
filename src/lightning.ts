import type { Point } from './traffic';

export const strikeWindowMs = 15 * 60_000;
export interface Strike {
  position: Point;
  time: number;
}
export interface StrikeFrame {
  valid: number;
  url: string;
}
export interface LightningLayer {
  frames: StrikeFrame[];
  bounds: [number, number, number, number];
}

export function lightningLayer(
  raw: unknown,
  base: URL,
): LightningLayer | undefined {
  if (
    !raw ||
    typeof raw !== 'object' ||
    !('frames' in raw) ||
    !('bounds' in raw)
  )
    return;
  const { frames, bounds } = raw;
  if (
    !Array.isArray(bounds) ||
    bounds.length !== 4 ||
    !bounds.every(Number.isFinite) ||
    bounds[0] < -180 ||
    bounds[0] >= 180 ||
    bounds[2] > bounds[0] + 360 ||
    bounds[1] < -90 ||
    bounds[3] > 90 ||
    bounds[0] >= bounds[2] ||
    bounds[1] >= bounds[3] ||
    !Array.isArray(frames)
  )
    return;
  const usable: StrikeFrame[] = [];
  for (const frame of frames) {
    if (typeof frame?.valid !== 'string' || typeof frame.url !== 'string')
      continue;
    const valid = Date.parse(frame.valid);
    let url: URL;
    try {
      url = new URL(frame.url, base);
    } catch {
      continue;
    }
    if (
      Number.isFinite(valid) &&
      !url.username &&
      !url.password &&
      (url.protocol === 'https:' ||
        (url.protocol === 'http:' && url.origin === base.origin))
    ) {
      usable.push({ valid, url: url.href });
    }
  }
  if (usable.length)
    return {
      frames: usable.sort((a, b) => b.valid - a.valid),
      bounds: [bounds[0], bounds[1], bounds[2], bounds[3]],
    };
}

export function recentFrame(layer: LightningLayer | undefined, time: number) {
  return layer?.frames.find(
    (f) => f.valid <= time && time - f.valid < strikeWindowMs,
  );
}

export async function loadStrikes(
  layer: LightningLayer,
  frame: StrikeFrame,
  signal: AbortSignal,
) {
  const response = await fetch(frame.url, { signal, cache: 'no-store' });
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
