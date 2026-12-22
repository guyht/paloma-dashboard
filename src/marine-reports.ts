import type { Point } from './traffic';
import { leg } from './routes.svelte';

const radarHost = 'https://tilecache.rainviewer.com';

export function radarScans(
  data: { host: string; radar: { past: { path: string; time: number }[] } },
  now: number,
) {
  if (data?.host !== radarHost) throw Error('Unexpected tile host');
  const past = data.radar?.past;
  if (!Array.isArray(past) || !Number.isFinite(now)) throw Error('No recent scan');
  // Frame generation time, not a claim about any individual radar's clock.
  // Use the provider's opaque path; the timestamp alone is not a tile ID.
  const paths = new Map<number, string>();
  for (const scan of past) {
    if (typeof scan?.path !== 'string' || !/^\/v2\/radar\/[a-z0-9]+$/i.test(scan.path) ||
        !Number.isSafeInteger(scan.time)) continue;
    const time = scan.time * 1000;
    if (time > 0 && time <= now && now - time < 90 * 60_000) paths.set(time, scan.path);
  }
  const scans = [...paths].sort(([a], [b]) => a - b).slice(-7);
  const latest = scans.at(-1)?.[0];
  if (!latest || now - latest >= 30 * 60_000) throw Error('No recent scan');
  return scans.map(([time, path]) => ({
    url: radarHost + path + '/256/{z}/{x}/{y}/2/1_1.png',
    time,
    expires: latest + 30 * 60_000,
    historical: time !== latest,
  }));
}

export const radarCoverage = {
  id: 'public-coverage', kind: 'Radar' as const, name: 'Dark shading = no coverage',
  url: radarHost + '/v2/coverage/0/256/{z}/{x}/{y}/0/0_0.png', maxzoom: 7,
};

// Only after Radar opt-in. Request a broad z5 tile, not GPS or a coordinate
// widget. This static mask describes nominal range, not station health or rain.
export async function radarCoverageAt(
  [lon, lat]: Point, signal: AbortSignal,
): Promise<'covered' | 'uncovered' | 'unknown'> {
  if (!Number.isFinite(lon) || !(Math.abs(lat) <= 85.05112878)) return 'unknown';
  const z = 5, size = 256, world = 2 ** z;
  const x = ((lon + 180) % 360 + 360) % 360 / 360 * world;
  const y = (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * world;
  const u = Math.floor((x % 1) * size), v = Math.floor((y % 1) * size);
  if (u < 1 || v < 1 || u >= size - 1 || v >= size - 1) return 'unknown';
  const url = radarCoverage.url.replace('{z}', String(z))
    .replace('{x}', String(Math.floor(x))).replace('{y}', String(Math.floor(y)));
  let bitmap: ImageBitmap | undefined;
  try {
    const response = await fetch(url, { signal, referrerPolicy: 'no-referrer' });
    if (!response.ok || !response.headers.get('Content-Type')?.startsWith('image/png')) return 'unknown';
    bitmap = await createImageBitmap(await response.blob());
    signal.throwIfAborted();
    if (bitmap.width !== size || bitmap.height !== size) return 'unknown';
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return 'unknown';
    ctx.drawImage(bitmap, 0, 0);
    // RainViewer: transparent = in range, opaque black = out. A mixed
    // neighbourhood straddles a boundary; don't imply point precision.
    const { data } = ctx.getImageData(u - 1, v - 1, 3, 3);
    let clear = true, black = true;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] !== 0) clear = false;
      if (data[i] || data[i + 1] || data[i + 2] || data[i + 3] !== 255) black = false;
    }
    return clear ? 'covered' : black ? 'uncovered' : 'unknown';
  } catch {
    signal.throwIfAborted();
    return 'unknown';
  } finally {
    bitmap?.close();
  }
}

export function lightningTime(bytes: ArrayBuffer) {
  const stamp = /GLM:(\d{4})(\d{3})(\d{2})(\d{2})(?!\d)/.exec(
    new TextDecoder().decode(bytes.slice(0, 512)),
  );
  if (!stamp) throw Error('Missing GLM timestamp');
  const [, year, day, hour, minute] = stamp.map(Number);
  const time = Date.UTC(year, 0, day, hour, minute);
  if (hour >= 24 || minute >= 60 || new Date(time).getUTCFullYear() !== year)
    throw Error('Invalid GLM timestamp');
  return time;
}

export function nearbyReports(text: string, point: Point, now: number) {
  return text
    .split('\n')
    .flatMap((line) => {
      const [id, lat, lon, y, m, d, h, min, dir, speed, gust, height, period] =
        line.trim().split(/\s+/);
      if (
        !/^[a-z0-9]{3,10}$/i.test(id) ||
        !(Math.abs(+lat) <= 90 && Math.abs(+lon) <= 180)
      )
        return [];
      const time = Date.UTC(+y, +m - 1, +d, +h, +min);
      const distance = leg(point, [+lon, +lat]).nm;
      if (
        !(now >= time && now - time < 7200000 && distance <= 500) ||
        !(+speed >= 0 || +height >= 0)
      )
        return [];
      return [
        {
          id,
          airport: false,
          time,
          distance,
          wind: +speed >= 0 ? Math.round((+speed * 3.6) / 1.852) : undefined,
          direction: +dir >= 0 ? +dir : undefined,
          gust: +gust >= 0 ? Math.round((+gust * 3.6) / 1.852) : undefined,
          waves: +height >= 0 ? +height : undefined,
          period: +period > 0 ? +period : undefined,
        },
      ];
    })
    .sort((a, b) => a.distance - b.distance)
    .slice(0, 3);
}

// Local station snapshots contain both buoy and airport observations. Never
// follow an arbitrary URL from a manifest or substitute a model for a station.
export async function regionalWind(signal: AbortSignal) {
  async function get(file: string) {
    const response = await fetch('weather/observations/' + file, { signal, cache: 'no-store' });
    if (!response.ok) throw Error('Regional observations unavailable');
    return response.json();
  }
  const { measuredWind } = await get('manifest.json');
  if (measuredWind?.status !== 'available' || measuredWind.url !== 'wind-points.json' ||
      !Number.isFinite(measuredWind.maxAgeMinutes) || measuredWind.maxAgeMinutes <= 0)
    throw Error('No regional wind feed');
  const { type, features } = await get('wind-points.json');
  if (type !== 'FeatureCollection' || !Array.isArray(features)) throw Error('Invalid regional feed');
  const maxAge = Math.min(120, measuredWind.maxAgeMinutes) * 60000;
  const stations = features.flatMap(feature => {
    const p = feature?.properties, g = feature?.geometry;
    if (g?.type !== 'Point' || !Array.isArray(g.coordinates) ||
        !['airport', 'marine-station'].includes(p?.observationType) ||
        typeof p.stationId !== 'string' || !/^[a-z0-9-]{1,20}$/i.test(p.stationId)) return [];
    const [lon, lat] = g.coordinates;
    const time = Date.parse(p.valid);
    if (!Number.isFinite(lon) || Math.abs(lon) > 180 || !Number.isFinite(lat) || Math.abs(lat) > 90 ||
        !Number.isFinite(time) || !Number.isFinite(p.speedMps) || p.speedMps < 0) return [];
    const direction = p.directionFromTrue;
    return [{
      id: String(p.stationId), airport: p.observationType === 'airport', time,
      position: [lon, lat] as Point,
      wind: Math.round(p.speedMps * 3.6 / 1.852),
      direction: !p.calm && !p.directionVariable && Number.isFinite(direction) && direction >= 0 && direction <= 360
        ? Number(direction) : undefined,
      gust: Number.isFinite(p.gustMps) && p.gustMps >= 0 ? Math.round(p.gustMps * 3.6 / 1.852) : undefined,
      waves: undefined, period: undefined,
    }];
  });
  return (point: Point, now: number) => stations
    .filter(r => r.time <= now && now - r.time < maxAge)
    .map(r => ({ ...r, distance: leg(point, r.position).nm }))
    .filter(r => r.distance <= 500)
    .sort((a, b) => a.distance - b.distance)
    .slice(0, 3);
}
