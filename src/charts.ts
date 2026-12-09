export interface RasterChart {
  name: string;
  description?: string;
  url: string;
  minzoom?: number;
  maxzoom?: number;
  bounds?: [number, number, number, number];
}

export async function discoverCharts(
  signal: AbortSignal,
): Promise<RasterChart[]> {
  const response = await fetch('/signalk/v2/api/resources/charts', { signal });
  if (!response.ok) throw new Error('Chart catalogue unavailable');
  const catalogue = await response.json();
  return Object.values(catalogue).filter((entry): entry is RasterChart => {
    if (!entry || typeof entry !== 'object') return false;
    const chart = entry as Partial<RasterChart> & { format?: string };
    return (
      typeof chart.name === 'string' &&
      typeof chart.url === 'string' &&
      /^\/[^/]/.test(chart.url) &&
      ['{x}', '{y}', '{z}'].every((tag) => chart.url!.includes(tag)) &&
      ['png', 'jpg', 'jpeg', 'webp'].includes(chart.format ?? '')
    );
  });
}
