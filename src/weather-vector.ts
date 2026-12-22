import type { Map } from 'maplibre-gl';
import type { Grid, Overlay } from './weather';
import { nearLongitude } from './navigation';
import type { Point } from './traffic';

type Samples = ArrayLike<number | null>;
export interface Vector { x: number; y: number }

// Use the same interpolation on the source grid and the screen cache. Never
// average compass bearings, or extend a neighbour into a missing/calm cell.
export function sampleVector(
  east: Samples, north: Samples, width: number, x: number, y: number, out: Vector,
  includeCalm = false,
) {
  const nearest = Math.round(y) * width + Math.round(x);
  const a = east[nearest], b = north[nearest];
  if (a == null || b == null || !Number.isFinite(a) || !Number.isFinite(b) || (!includeCalm && a * a + b * b < 0.0001)) return false;
  let u = 0, v = 0, sum = 0;
  for (let j = Math.floor(y); j <= Math.ceil(y); j++) {
    for (let i = Math.floor(x); i <= Math.ceil(x); i++) {
      const k = j * width + i;
      const e = east[k], n = north[k];
      if (e == null || n == null || !Number.isFinite(e) || !Number.isFinite(n)) continue;
      const weight = (1 - Math.abs(i - x)) * (1 - Math.abs(j - y));
      u += weight * e;
      v += weight * n;
      sum += weight;
    }
  }
  if (!sum) return false;
  out.x = u / sum;
  out.y = v / sum;
  return includeCalm || out.x * out.x + out.y * out.y >= 0.0001;
}

// Screen coordinates in CSS pixels: east right, north up, then rotate the chart.
export function screenVector(map: Map, { layer, grid, isLand }: NonNullable<Overlay['vectors']>) {
  const [west, south, east, north] = layer.bounds;
  const angle = map.getBearing() * Math.PI / 180;
  const c = Math.cos(angle), s = Math.sin(angle);
  // Renderers visit the same screen lattice until resize, motion or a camera
  // change. Keep the corresponding model coordinates, including coast masks.
  const columns: number[] = [], rows: number[] = [];
  return (x: number, y: number, out: Vector, index: number, data: Grid = grid) => {
    if (!data.north) return false;
    if (columns[index] === undefined) {
      const pos = map.unproject([x, y]).wrap();
      const p: Point = [nearLongitude(pos.lng, (west + east) / 2), pos.lat];
      const masked = p[0] < west || p[0] > east || p[1] < south || p[1] > north || isLand?.(p);
      columns[index] = masked ? NaN : (p[0] - west) / (east - west) * (layer.width - 1);
      rows[index] = (north - p[1]) / (north - south) * (layer.height - 1);
    }
    if (!Number.isFinite(columns[index]) ||
        !sampleVector(data.values, data.north, layer.width, columns[index], rows[index], out)) return false;
    const { x: u, y: v } = out;
    out.x = u * c - v * s;
    out.y = -(u * s + v * c);
    return true;
  };
}
