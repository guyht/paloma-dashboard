import { cacheableChart, expiresAt, mayStore } from './chart-cache';

export interface RasterChart {
  id: string;
  name: string;
  description?: string;
  url: string;
  minzoom?: number;
  maxzoom?: number;
  bounds?: [number, number, number, number];
}

// Only allow the known online imagery template, never arbitrary catalogue hosts.
export const onlineImagery: RasterChart = {
  id: 'satellite-esri-world-imagery-online',
  name: 'Esri World Imagery',
  url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
  maxzoom: 19,
};

const observedKinds = {
  'nws-radar-caribbean': 'Radar',
  'rainviewer-radar': 'Radar',
  'eumetsat-lightning': 'Lightning',
} as const;
export interface ObservationTiles extends RasterChart {
  kind: 'Radar' | 'Lightning';
}

export async function discoverCharts(
  signal: AbortSignal,
): Promise<{ charts: RasterChart[]; observations: ObservationTiles[]; until: number }> {
  const response = await fetch('/signalk/v2/api/resources/charts', { signal });
  if (!response.ok) throw new Error('Chart catalogue unavailable');
  const catalogue: unknown = await response.json();
  if (!catalogue || typeof catalogue !== 'object' || Array.isArray(catalogue))
    throw new Error('Invalid chart catalogue');
  const charts: RasterChart[] = [],
    observations: ObservationTiles[] = [];
  for (const [id, entry] of Object.entries(catalogue)) {
    if (!entry || typeof entry !== 'object') continue;
    const chart = entry as Partial<RasterChart> & { format?: string };
    const { name, url, format, ...options } = chart;
    if (
      typeof name !== 'string' ||
      typeof url !== 'string' ||
      (!url.startsWith('/') && url !== onlineImagery.url) ||
      url.startsWith('//') ||
      url.includes('\\') ||
      !['{x}', '{y}', '{z}'].every((tag) => url.includes(tag)) ||
      (url !== onlineImagery.url &&
        !['png', 'jpg', 'jpeg', 'webp'].includes(format?.toLowerCase?.() ?? ''))
    )
      continue;
    const raster = { ...options, id, name, url };
    if (Object.hasOwn(observedKinds, id))
      observations.push({
        ...raster,
        kind: observedKinds[id as keyof typeof observedKinds],
      });
    else charts.push(raster);
  }
  const now = Date.now();
  const until = mayStore(response.headers) ? Math.min(now + hintAge, expiresAt(response.headers, now)) : 0;
  return { charts, observations, until };
}

// Keep a single short-lived local source hint, never the whole catalogue,
// credentials, imagery providers, vessel location or camera. Revalidate on open.
const hintAge = 5 * 60_000;
export function saveHint(key: string, chart: RasterChart | undefined, until: number) {
  try {
    if (!chart || !(until > Date.now()) || !cacheableChart(chart)) {
      localStorage.removeItem(key);
      return;
    }
    const { id, name, url, bounds, minzoom, maxzoom } = chart;
    localStorage.setItem(key, JSON.stringify({ until, id, name, url, bounds, minzoom, maxzoom }));
  } catch { /* Private storage is optional. */ }
}
export function readHint(key: string, preference: string | null): RasterChart | undefined {
  try {
    const { until, id, name, url, bounds, minzoom, maxzoom } = JSON.parse(localStorage.getItem(key) || '{}');
    if (!(until > Date.now() && until <= Date.now() + hintAge) ||
        typeof id !== 'string' || !id || (preference !== null && id !== preference) ||
        typeof name !== 'string' || typeof url !== 'string' ||
        [minzoom, maxzoom].some(z => z !== undefined && (!Number.isInteger(z) || z < 0 || z > 24)) ||
        (minzoom ?? 0) > (maxzoom ?? 24) ||
        (bounds !== undefined && (!Array.isArray(bounds) || bounds.length !== 4 || !bounds.every(Number.isFinite)))) return;
    const chart = { id, name, url, bounds, minzoom, maxzoom };
    if (cacheableChart(chart)) return chart;
  } catch { /* Invalid local hint: wait for discovery. */ }
}

export function chartPair(charts: RasterChart[]) {
  const title = (c: RasterChart) => c.id + ' ' + c.name;
  const sonar =
    charts.find(
      (c) => /navionics/i.test(title(c)) && /sonar/i.test(title(c)),
    ) ?? charts.find((c) => /sonar/i.test(title(c)));
  const imagery = (c: RasterChart) =>
    c.url === onlineImagery.url ||
    /satellite|imagery|aerial|\bsat\b/i.test(title(c));
  const satellite = charts
    .filter((c) => imagery(c) && c !== sonar)
    .sort((a, b) => rank(b) - rank(a))[0];
  function rank(c: RasterChart) {
    return /uncached|no[n ]?[-_ ]?cache|online|live/i.test(title(c))
      ? 2
      : /cache|offline/i.test(title(c))
        ? 0
        : 1;
  }
  return {
    sonar,
    base: sonar ?? charts.find((c) => !imagery(c)),
    satellite: satellite && rank(satellite) ? satellite : onlineImagery,
  };
}
