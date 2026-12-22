import type { Map as Chart } from 'maplibre-gl';
import type { Point } from './traffic';

export type Hit = {
  title: string;
  source: string;
  description: string;
  distance: number;
  depth?: string;
  hazard: boolean;
};
type XY = { x: number; y: number };
type Project = (point: Point) => XY;
type Properties = Record<string, unknown>;

// A rendered label can extend into the query box even if the rock or
// sounding it labels is outside it. Test the geometry against the circle.
export function distanceToFeature(
  geometry: GeoJSON.Geometry,
  project: Project,
  tap: XY,
): number {
  const xy = ([x, y]: number[]) => project([x, y]);
  const point = (p: XY) => Math.hypot(p.x - tap.x, p.y - tap.y);
  function line(coords: number[][], ring = false) {
    let best = Infinity,
      inside = false;
    if (!coords.length) return { best, inside };
    let a = xy(coords[0]);
    best = point(a);
    for (let i = 1; i < coords.length; i++) {
      const b = xy(coords[i]),
        dx = b.x - a.x,
        dy = b.y - a.y;
      if (
        ring &&
        a.y > tap.y !== b.y > tap.y &&
        tap.x < a.x + ((tap.y - a.y) * dx) / dy
      )
        inside = !inside;
      const t = Math.max(
        0,
        Math.min(
          1,
          ((tap.x - a.x) * dx + (tap.y - a.y) * dy) / (dx * dx + dy * dy || 1),
        ),
      );
      best = Math.min(best, point({ x: a.x + t * dx, y: a.y + t * dy }));
      a = b;
    }
    return { best, inside };
  }
  function polygon(rings: number[][][]) {
    let best = Infinity,
      inside = false;
    for (const ring of rings) {
      const result = line(ring, true);
      best = Math.min(best, result.best);
      if (result.inside) inside = !inside;
    }
    return inside ? 0 : best;
  }
  switch (geometry.type) {
    case 'Point':
      return point(xy(geometry.coordinates));
    case 'LineString':
      return line(geometry.coordinates).best;
    case 'Polygon':
      return polygon(geometry.coordinates);
    case 'MultiPoint':
      return Math.min(...geometry.coordinates.map((p) => point(xy(p))));
    case 'MultiLineString':
      return Math.min(...geometry.coordinates.map((l) => line(l).best));
    case 'MultiPolygon':
      return Math.min(...geometry.coordinates.map(polygon));
    case 'GeometryCollection':
      return Math.min(
        ...geometry.geometries.map((g) => distanceToFeature(g, project, tap)),
      );
  }
}

const names: Record<string, string> = {
  depare: 'Depth area',
  contours: 'Depth contour',
  soundings: 'Sounding',
  surface_gap: 'Depth unknown',
  drying: 'Drying area',
  land: 'Land',
  wetland: 'Wetland',
  coastline: 'Coastline',
  limits: 'Chart limit',
  tidal_stream: 'Tidal stream',
  islets: 'Islet',
  current: 'Current',
  names: 'Place',
  sea_area: 'Sea area',
  seamark: 'Seamark',
  light: 'Light',
  pier_lines: 'Pier',
  pier_polygons: 'Pier',
  bridges: 'Bridge',
  place_labels: 'Place',
  water_polygons_labels: 'Waterway',
  pois: 'Point of interest',
};
const words = (v: unknown) =>
  typeof v === 'string' ? v.trim().replaceAll('_', ' ') : '';
const number = (v: unknown) =>
  typeof v === 'number' && Number.isFinite(v) ? v : undefined;

export function describeFeature(
  layer: string,
  p: Properties,
  source: string,
  distance: number,
): Hit | undefined {
  if (!Object.hasOwn(names, layer)) return;
  const label =
    words(p.name) ||
    words(p.label) ||
    words(p.text) ||
    words(p['seamark:name']);
  const kind =
    words(p['seamark:type']) ||
    words(p.type) ||
    words(p.class) ||
    words(p.kind);
  let title = names[layer],
    depth: string | undefined;
  const details: string[] = [];
  if (layer === 'depare') {
    // Keep bands as intervals. Never turn a missing bound or a colour into a sounding.
    const lo = number(p.drval1),
      hi = number(p.drval2);
    if (
      (!p.sys || p.sys === 'm') &&
      lo !== undefined &&
      hi !== undefined &&
      lo <= hi
    )
      depth = lo + '–' + hi + ' m';
    else title = 'Depth range unavailable';
  } else if (layer === 'soundings' || layer === 'contours') {
    const value = number(p.depth_m);
    if (value !== undefined) depth = value + ' m';
    else if (layer === 'contours' && number(p.depth_abs_m) !== undefined)
      details.push('Magnitude ' + p.depth_abs_m + ' m · sign unavailable');
  } else {
    if (kind && layer !== 'names' && layer !== 'current')
      title = kind[0].toUpperCase() + kind.slice(1);
    if (label && label.toLowerCase() !== title.toLowerCase())
      title = label + ' · ' + title;
    for (const [key, value] of Object.entries(p)) {
      if (
        !/^(category|restriction|shape|color|colour|water_level|light|light_color|function|topmark_shape|access|depth|seamark:.+)$/.test(
          key,
        ) ||
        key === 'seamark:type' ||
        key === 'seamark:name' ||
        value == null ||
        value === ''
      )
        continue;
      details.push(
        words(key.replace(/^seamark:/, '').replaceAll(':', ' ')) +
          ' · ' +
          words(String(value)),
      );
    }
  }
  if (
    p.depth_origin === 'interpolated' ||
    p.depth_origin === 'inferred' ||
    p.interpolated === true ||
    p.interpolated === 1 ||
    p.surface_source === 'mesh_interpolation'
  ) {
    title = 'Estimated ' + title.toLowerCase();
  }
  if (p.depth_confidence)
    details.push('Confidence · ' + words(p.depth_confidence));
  if (p.conflicting_evidence) details.push('Conflicting evidence');
  if (depth) title += ' · ' + depth;
  const hazard =
    /rock|wreck|reef|obstruction|danger|prohibited|restricted|drying|shoal/i.test(
      [kind, title, p.family, p.restriction].join(' '),
    );
  return {
    title,
    source,
    description: details.join('  ·  '),
    distance,
    depth,
    hazard,
  };
}

export function chartDetails(
  map: Chart,
  tap: XY,
  radius: number,
  charts: { id: string; name: string }[],
  notes: { title: string; text: string; position: Point }[] = [],
) {
  const { x, y } = tap;
  const origin = map.unproject([x, y]);
  const perPixel = origin.distanceTo(map.unproject([x + radius, y])) / radius;
  radius = Math.min(radius, 100 / perPixel);
  const metres = radius * perPixel;
  const project: Project = ([lng, lat]) =>
    map.project([lng + 360 * Math.round((origin.lng - lng) / 360), lat]);
  const hits = new Map<string, Hit>();
  for (const note of notes) {
    const p = project(note.position);
    const d = Math.hypot(p.x - x, p.y - y);
    if (d <= radius)
      hits.set(JSON.stringify(note), {
        title: note.title,
        source: 'Chart note',
        description: note.text,
        distance: (d * metres) / radius,
        hazard: false,
      });
  }
  const features = map.queryRenderedFeatures([
    [x - radius, y - radius],
    [x + radius, y + radius],
  ]);
  for (const feature of features) {
    const layer = feature.sourceLayer;
    if (!layer || !Object.hasOwn(names, layer)) continue;
    const source =
      charts.find((c) => c.id === feature.source)?.name ??
      (feature.source === 'ow-source-seamap'
        ? 'OpenSeaMap · Open Waters'
        : feature.source === 'ow-source-seascape-vector'
          ? 'Open Waters · Seascape'
          : feature.source === 'ow-source-versatiles-shortbread'
            ? 'VersaTiles'
            : undefined);
    if (!source) continue;
    const geometry = feature.geometry;
    const pixels = distanceToFeature(geometry, project, tap);
    if (!(pixels <= radius)) continue;
    const item = describeFeature(
      layer,
      feature.properties,
      source,
      (pixels * metres) / radius,
    );
    if (!item) continue;
    // Multiple styles, tile boundaries and repeated world copies can all
    // return the same object. Preserve distinct soundings of equal depth.
    const key = JSON.stringify([
      source,
      layer,
      feature.id,
      item.title,
      item.description,
      geometry.type === 'Point' ? geometry.coordinates : undefined,
    ]);
    const previous = hits.get(key);
    if (!previous || previous.distance > item.distance) hits.set(key, item);
  }
  return {
    point: origin.wrap().toArray() as Point,
    metres,
    radius,
    items: sortHits([...hits.values()]),
    loading: charts.length > 0,
    incomplete: false,
  };
}
export function sortHits(items: Hit[]) {
  return items.sort(
    (a, b) =>
      Number(b.hazard) - Number(a.hazard) ||
      a.distance - b.distance ||
      Number(!!b.depth) - Number(!!a.depth),
  );
}
export type ChartPick = ReturnType<typeof chartDetails>;
