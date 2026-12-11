export interface RasterChart {
  name: string;
  description?: string;
  url: string;
  minzoom?: number;
  maxzoom?: number;
  bounds?: [number, number, number, number];
}

const observedKinds = {
  'nws-radar-caribbean': 'Radar',
  'rainviewer-radar': 'Radar',
  'eumetsat-lightning': 'Lightning',
} as const;
export interface ObservationTiles extends RasterChart {
  id: string;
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
  const charts: RasterChart[] = [], observations: ObservationTiles[] = [];
  for (const [id, entry] of Object.entries(catalogue)) {
    if (!entry || typeof entry !== 'object') continue;
    const chart = entry as Partial<RasterChart> & { format?: string };
    const { name, url, format, ...options } = chart;
    if (typeof name !== 'string' || typeof url !== 'string' ||
        !url.startsWith('/') || url.startsWith('//') || url.includes('\\') ||
        !['{x}', '{y}', '{z}'].every(tag => url.includes(tag)) ||
        !['png', 'jpg', 'jpeg', 'webp'].includes(format ?? '')) continue;
    const raster = { ...options, name, url };
    if (Object.hasOwn(observedKinds, id))
      observations.push({ ...raster, id, kind: observedKinds[id as keyof typeof observedKinds] });
    else charts.push(raster);
  }
  return { charts, observations };
}
