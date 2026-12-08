/**
 * Signal K chart metadata → Web Mercator raster tiles.
 *
 * Ported from public/chart-sources.js. The rules encoded here are domain rules
 * learned the hard way and must not be "simplified":
 *  - Navionics answers deep zooms with a hatched, watermarked preview that reads
 *    as charted water at the helm, so the paint ceiling stops below it.
 *  - A chart URL is only persisted when it carries no credentials, fragment or
 *    unknown query parameters.
 *  - A saved chart pair is not a promise: it is resolved against what the
 *    server actually serves.
 */

export const PREVIEW_ZOOM = 16;

export type ChartKind = 'raster' | 'style';

export interface Chart {
  id: string;
  name: string;
  type: string;
  format: string;
  projection: string;
  scheme: 'xyz' | 'tms';
  minzoom: number;
  maxzoom: number;
  paintMax?: number;
  bounds: [number, number, number, number] | null;
  url: string;
  kind: ChartKind;
  serverCached: boolean;
  cacheable: boolean;
  available: boolean;
  reason: string;
}

const SAFE_PARAMS = /^(v|g|version|style|format|scale|transparent|request|service|layers|styles|crs|srs|width|height)$/i;

export function paintCeiling(url: string, maxzoom: number): number {
  let path = '';
  try {
    path = new URL(url).pathname;
  } catch {
    return maxzoom;
  }
  if (/\/chart-tiles\/navionics(?:-sonar)?\//i.test(path)) return Math.min(maxzoom, PREVIEW_ZOOM);
  return maxzoom;
}

export function safeToSave(url: string): boolean {
  try {
    const u = new URL(url);
    return (
      !u.username &&
      !u.password &&
      !u.hash &&
      Array.from(u.searchParams.keys()).every((key) => SAFE_PARAMS.test(key))
    );
  } catch {
    return false;
  }
}

type RawChart = Record<string, unknown>;

export function normalize(id: string, input: unknown, server: string): Chart {
  const c = ((input as { value?: RawChart })?.value ?? input ?? {}) as RawChart;

  const out: Chart = {
    id: String(id),
    name: typeof c.name === 'string' ? c.name : String(id),
    type: String(c.type ?? 'tilelayer'),
    format: String(c.format ?? '').toLowerCase().replace(/^image\//, ''),
    projection: String(c.projection ?? c.crs ?? 'EPSG:3857'),
    scheme: (c.scheme === 'tms' ? 'tms' : 'xyz'),
    minzoom: c.minzoom === undefined ? 0 : Number(c.minzoom),
    maxzoom: c.maxzoom === undefined ? 18 : Number(c.maxzoom),
    bounds: (c.bounds as Chart['bounds']) ?? null,
    url: '',
    kind: 'raster',
    serverCached: false,
    cacheable: false,
    available: false,
    reason: ''
  };

  const fail = (reason: string) => {
    out.reason = reason;
    out.available = false;
    return out;
  };

  out.kind = /^mapstyleJSON$/i.test(out.type) ? 'style' : 'raster';

  if (out.kind !== 'style' && !/^(tilelayer|WMS|WMTS)$/i.test(out.type)) return fail(`Unsupported chart type: ${out.type}`);
  if (out.kind !== 'style' && !/^(png|jpg|jpeg|webp|gif|avif)$/.test(out.format)) return fail('Needs raster image tiles');
  if (!/^(EPSG:3857|EPSG:900913|3857)$/i.test(out.projection)) return fail('Needs Web Mercator projection');
  if (
    !Number.isInteger(out.minzoom) || !Number.isInteger(out.maxzoom) ||
    out.minzoom < 0 || out.maxzoom > 24 || out.minzoom > out.maxzoom
  ) return fail('Invalid zoom limits');

  const b = out.bounds;
  if (b !== null) {
    if (
      !Array.isArray(b) || b.length !== 4 || !b.every(Number.isFinite) ||
      b[0] < -180 || b[2] > 180 || b[1] < -90 || b[3] > 90 || b[0] >= b[2] || b[1] >= b[3]
    ) return fail('Invalid chart bounds');
  }

  if (out.scheme !== 'xyz' && out.scheme !== 'tms') return fail('Unsupported tile row scheme');

  try {
    if (typeof c.url !== 'string' || !c.url) return fail('No tile URL');
    const u = new URL(c.url, `${server}/`);
    if (!/^https?:$/.test(u.protocol) || u.username || u.password || u.hash) return fail('Unsafe tile URL');
    out.url = u.href.replace(/%7B/gi, '{').replace(/%7D/gi, '}');

    if (out.kind === 'style') {
      if (/[{}]/.test(out.url)) return fail('Needs a MapLibre style document URL');
      out.available = true;
      out.cacheable = false;
      return out;
    }

    if (!/{z}/.test(out.url) || !/{x}/.test(out.url) || !/{-?y}/.test(out.url) || /{(?!z}|x}|-?y})[^}]*}/.test(out.url)) {
      return fail('Needs an XYZ/TMS tile URL or SignalK proxy');
    }

    out.serverCached =
      u.origin === new URL(server).origin &&
      /^\/signalk\/chart-tiles\/[^/]+\/(?:%7Bz%7D|{z})\/(?:%7Bx%7D|{x})\/(?:%7B-?y%7D|{-?y})(?:\.[a-z0-9]+)?$/i.test(u.pathname);

    out.paintMax = paintCeiling(out.url, out.maxzoom);
  } catch {
    return fail('Invalid tile URL');
  }

  out.cacheable = safeToSave(out.url);
  out.available = true;
  return out;
}

export function catalogue(resources: unknown, server: string): Chart[] {
  if (!resources || typeof resources !== 'object' || Array.isArray(resources)) return [];
  return Object.entries(resources as Record<string, unknown>).map(([id, value]) => normalize(id, value, server));
}

export function tileURL(chart: Chart | null | undefined, z: number, x: number, y: number): string | null {
  const top = chart && (chart.paintMax === undefined ? chart.maxzoom : chart.paintMax);
  if (
    !chart || !chart.available || chart.kind === 'style' ||
    ![z, x, y].every(Number.isInteger) ||
    z < chart.minzoom || z > (top as number) ||
    x < 0 || y < 0 || x >= 2 ** z || y >= 2 ** z
  ) return null;

  const flipped = 2 ** z - 1 - y;
  return chart.url
    .replace(/{z}/g, String(z))
    .replace(/{x}/g, String(x))
    .replace(/{-y}/g, String(flipped))
    .replace(/{y}/g, chart.scheme === 'tms' ? String(flipped) : String(y));
}

/**
 * Resolve the quick-switch pair against what the server actually serves: the
 * boat's own cached charts first, online sources only when it has none.
 */
export function resolvePair(charts: Chart[] | null, pair: string[] | null, selected?: string): string[] {
  const list = charts ?? [];
  const wanted = pair ?? [];
  const available = list.filter((c) => c.available && c.kind !== 'style');
  const served = available.filter((c) => c.serverCached);
  const pool = served.length ? served : available;
  const depth = (c: Chart) => (c.paintMax === undefined ? c.maxzoom : c.paintMax);
  const has = (id: string) => pool.some((c) => c.id === id);

  const out: string[] = [];
  const fill = (id?: string) => {
    if (out.length < 2 && typeof id === 'string' && has(id) && !out.includes(id)) out.push(id);
  };

  wanted.forEach(fill);
  fill(selected);
  pool.slice().sort((a, b) => depth(b) - depth(a)).forEach((c) => fill(c.id));

  if (!out.length) return [];
  while (out.length < 2) out.push(out[0]);
  return out;
}

export function persistable(charts: Chart[]): Array<Partial<Chart>> {
  return charts
    .filter((c) => c.available && safeToSave(c.url))
    .map((c) => ({
      id: c.id, name: c.name, type: c.type, format: c.format, projection: c.projection,
      scheme: c.scheme, minzoom: c.minzoom, maxzoom: c.maxzoom, paintMax: c.paintMax,
      bounds: c.bounds, url: c.url
    }));
}
