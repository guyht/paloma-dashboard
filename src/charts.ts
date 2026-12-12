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
): Promise<{ charts: RasterChart[]; observations: ObservationTiles[] }> {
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
  return { charts, observations };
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
