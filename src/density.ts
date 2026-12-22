import type { ObservationTiles } from './charts';

const service = 'https://nowcoast.noaa.gov/geoserver/observations/lightning_detection/ows';
const wms = service + '?SERVICE=WMS&VERSION=1.1.1&REQUEST=';
const layer = 'ldn_lightning_strike_density';
const cadence = 15 * 60_000;

// Never follow a link in the capabilities document or in a local manifest.
function utc(value: unknown) {
  if (typeof value !== 'string') return;
  const stamp = value.replace(/\+00:00$/, 'Z').replace(/(:\d\d)Z$/, '$1.000Z');
  const time = Date.parse(stamp);
  if (Number.isFinite(time) && new Date(time).toISOString() === stamp) return time;
}

// NOAA WMS 1.1.1 advertises discrete times with nearestValue=1. Never fill a
// gap by generating quarter hours or by combining different publications.
function advertisedTimes(xml: string) {
  const entry = xml.replace(/<!--[\s\S]*?-->/g, '').split(/<\/?Layer\b[^>]*>/)
    .find(part => /<Name>\s*ldn_lightning_strike_density\s*<\/Name>/.test(part));
  const extent = entry?.match(/<Extent\b[^>]*\bname=["']time["'][^>]*>([^<]*)<\/Extent>/)?.[1];
  const times = new Set<number>();
  for (const value of extent?.split(',') ?? []) {
    const time = utc(value.trim());
    if (time !== undefined && time % cadence === 0) times.add(time);
  }
  return [...times].sort((a, b) => b - a);
}

export async function densityTimes(signal: AbortSignal): Promise<number[]> {
  signal.throwIfAborted();
  try {
    // Leave time inside the caller's 8 s deadline for the onboard index.
    const response = await fetch(wms + 'GetCapabilities', {
      signal: AbortSignal.any([signal, AbortSignal.timeout(4000)]),
      cache: 'no-store', referrerPolicy: 'no-referrer',
    });
    if (response.ok) {
      const xml = await response.text();
      if (xml.includes('</WMT_MS_Capabilities>')) return advertisedTimes(xml);
    }
  } catch {
    // Network failure or the shorter index timeout: try the onboard mirror.
  }
  signal.throwIfAborted();
  const local = await fetch('weather/observations/manifest.json', { signal, cache: 'no-store' });
  if (!local.ok) throw Error('Observation feed unavailable');
  const { lightning } = await local.json();
  if (lightning?.id !== 'noaa-density' || lightning.status !== 'available' ||
      lightning.cadenceMinutes !== 15 || !Array.isArray(lightning.frames)) return [];
  const times = new Set<number>();
  for (const frame of lightning.frames) {
    const time = utc(frame?.valid);
    if (time !== undefined) times.add(time);
  }
  return [...times].sort((a, b) => b - a);
}

export function densityTime(times: number[], now: number, instant?: number) {
  const selected = instant ?? now;
  if (!Number.isFinite(now) || selected > now) return;
  const window = instant === undefined ? 55 * 60_000 : cadence;
  let latest: number | undefined;
  for (const time of times) {
    // nowCOAST has a rolling four-hour extent. Never reuse a stale index
    // to request a historical time that may now resolve to a different scan.
    if (time <= selected && selected - time < window && now - time <= 4 * 3600_000 &&
        (latest === undefined || time > latest)) latest = time;
  }
  return latest;
}

// The service abstract specifies 110°E eastwards across the dateline to
// Greenwich. MapLibre bounds alone cannot express both longitude ranges.
export function densityCovers([lon, lat]: readonly [number, number]) {
  return lat >= -25 && lat <= 80 && ((lon >= -180 && lon <= 0) || (lon >= 110 && lon <= 180));
}

export function densityTile(time: number): ObservationTiles {
  return {
    id: 'density-' + time, kind: 'Lightning', name: 'NOAA density',
    description: '15-minute lightning strike density · 8 km grid',
    bounds: [-180, -25, 180, 80], maxzoom: 7,
    url: wms + 'GetMap&LAYERS=' + layer + '&FORMAT=image%2Fpng&TRANSPARENT=true' +
      '&SRS=EPSG:3857&WIDTH=256&HEIGHT=256&BBOX={bbox-epsg-3857}&TIME=' +
      new Date(time).toISOString() + '&EXCEPTIONS=application%2Fvnd.ogc.se_xml',
  };
}
