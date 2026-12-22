import { VectorTile } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';
import { chartArchive } from './chartforge';
import type { RasterChart } from './charts';
import {
  describeFeature,
  distanceToFeature,
  sortHits,
  type Hit,
  type ChartPick,
} from './chart-details';

// Overview tiles omit soundings and range bounds. Read only the detailed tiles
// intersecting this tap, reusing MapLibre's PMTiles archive and directory cache.
async function readChart(
  pin: ChartPick,
  chart: RasterChart,
  signal: AbortSignal,
) {
  const archive = chartArchive(chart);
  const h = await archive.getHeader();
  const [lng, lat] = pin.point;
  const degrees = pin.metres / 111195,
    cosine = Math.cos((lat * Math.PI) / 180);
  if (
    lat < h.minLat - degrees ||
    lat > h.maxLat + degrees ||
    lng < h.minLon - degrees / cosine ||
    lng > h.maxLon + degrees / cosine
  )
    return;
  const circumference = 40030228 * cosine;
  const z = Math.min(
    16,
    h.maxZoom,
    Math.floor(Math.log2(circumference / (2 * pin.metres))),
  );
  if (z < h.minZoom) return;
  const n = 2 ** z;
  const x = ((lng + 180) / 360) * n,
    y = ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * n;
  const r = (pin.metres * n) / circumference;
  const project = ([lon, latitude]: number[]) => ({
    x: ((((lon - lng + 540) % 360) - 180) * circumference) / 360,
    y: (latitude - lat) * 111195,
  });
  const hits = new Map<string, Hit>();
  let covered = false;
  async function tileAt(tx: number, ty: number) {
    if (signal.aborted) return;
    const tile = await archive.getZxy(z, tx, ty, signal);
    if (!tile || signal.aborted) return;
    covered = true;
    const vt = new VectorTile(new PbfReader(new Uint8Array(tile.data)));
    for (const [key, layer] of Object.entries(vt.layers)) {
      for (let i = 0; i < layer.length; i++) {
        const f = layer.feature(i);
        const item = describeFeature(key, f.properties, chart.name, 0);
        if (!item) continue;
        const geo = f.toGeoJSON(tx, ty, z).geometry;
        const distance = distanceToFeature(geo, project, { x: 0, y: 0 });
        if (!(distance <= pin.metres)) continue;
        item.distance = distance;
        const id = JSON.stringify([
          key,
          item.title,
          item.description,
          geo.type === 'Point' ? geo.coordinates : f.id,
        ]);
        const old = hits.get(id);
        if (!old || distance < old.distance) hits.set(id, item);
      }
    }
  }
  const tiles = [];
  for (let tx = Math.floor(x - r); tx <= Math.floor(x + r); tx++)
    for (
      let ty = Math.max(0, Math.floor(y - r));
      ty <= Math.min(n - 1, Math.floor(y + r));
      ty++
    )
      tiles.push(tileAt((tx + n) % n, ty));
  await Promise.all(tiles);
  if (covered) return { source: chart.name, items: [...hits.values()] };
}

export async function readLocalDetail(
  pin: ChartPick,
  charts: RasterChart[],
  signal: AbortSignal,
): Promise<ChartPick> {
  const results = await Promise.allSettled(
    charts.map((c) => readChart(pin, c, signal)),
  );
  let items = pin.items,
    incomplete = false;
  for (const result of results) {
    if (result.status === 'rejected') {
      incomplete = true;
      continue;
    }
    const chart = result.value;
    if (chart)
      items = items
        .filter((i) => i.source !== chart.source)
        .concat(chart.items);
  }
  return { ...pin, items: sortHits(items), loading: false, incomplete };
}
