/**
 * Isobars from a gridded pressure field.
 *
 * The legacy helm hand-rolled marching squares in weather-isobars.ts. d3-contour
 * solves the same problem in a maintained library, so this module only has to do
 * the part that is genuinely ours: mapping grid cells onto lon/lat and keeping
 * the contour values honest in hPa.
 */

import { contours } from 'd3-contour';

export interface PressureGrid {
  /** Number of columns and rows. */
  width: number;
  height: number;
  /** Row-major, `height` rows of `width` values, in hPa. NaN for no data. */
  values: number[];
  /** [west, south, east, north] the grid covers. */
  bounds: [number, number, number, number];
}

export interface IsobarFeature {
  type: 'Feature';
  properties: { pressure: number };
  geometry: { type: 'MultiLineString'; coordinates: [number, number][][] };
}

export interface IsobarCollection {
  type: 'FeatureCollection';
  features: IsobarFeature[];
}

/** Round contour levels to a sensible interval for the pressure range present. */
export function niceThresholds(grid: PressureGrid, interval = 4): number[] {
  let min = Infinity;
  let max = -Infinity;
  for (const v of grid.values) {
    if (!Number.isFinite(v)) continue;
    if (v < min) min = v;
    if (v > max) max = v;
  }
  if (!Number.isFinite(min) || !Number.isFinite(max) || max <= min) return [];
  const first = Math.ceil(min / interval) * interval;
  const out: number[] = [];
  for (let v = first; v <= max; v += interval) out.push(Math.round(v * 100) / 100);
  return out;
}

/**
 * d3-contour returns the *filled region* above each level, so a ring is the
 * isobar plus the stretches where it runs along the grid border. Drop the
 * border stretches and keep the interior runs: that is the actual contour.
 */
function interiorRuns(ring: [number, number][], width: number, height: number): [number, number][][] {
  const onEdge = ([x, y]: [number, number]) =>
    x <= 0 || y <= 0 || x >= width || y >= height;

  const runs: [number, number][][] = [];
  let current: [number, number][] = [];
  for (const point of ring) {
    if (onEdge(point)) {
      if (current.length > 1) runs.push(current);
      current = [];
    } else {
      current.push(point);
    }
  }
  if (current.length > 1) runs.push(current);
  return runs;
}

function toLonLat(grid: PressureGrid, x: number, y: number): [number, number] {
  const [w, s, e, n] = grid.bounds;
  // d3-contour emits cell-centre coordinates in a half-open index space, and
  // smoothing can push a point a fraction past the edge; clamp so a contour can
  // never be drawn outside the field it came from.
  const lon = Math.min(e, Math.max(w, w + ((x + 0.5) / grid.width) * (e - w)));
  const lat = Math.min(n, Math.max(s, n - ((y + 0.5) / grid.height) * (n - s)));
  return [lon, lat];
}

export function isobars(grid: PressureGrid, interval = 4, thresholds?: number[]): IsobarCollection {
  const levels = thresholds ?? niceThresholds(grid, interval);
  if (!levels.length || grid.width < 2 || grid.height < 2) {
    return { type: 'FeatureCollection', features: [] };
  }

  const generator = contours()
    .size([grid.width, grid.height])
    .thresholds(levels)
    .smooth(true);

  const shapes = generator(grid.values.map((v) => (Number.isFinite(v) ? v : NaN)) as number[]);

  const features: IsobarFeature[] = shapes.map((shape) => {
    const lines: [number, number][][] = [];
    for (const polygon of shape.coordinates) {
      for (const ring of polygon as [number, number][][]) {
        const runs = interiorRuns(ring, grid.width, grid.height);
        if (runs.length) {
          for (const run of runs) lines.push(run.map(([x, y]) => toLonLat(grid, x, y)));
        } else if (ring.length > 1) {
          // A level that follows the whole border strips to nothing. Drawing the
          // ring is better than drawing no isobar at all.
          lines.push(ring.map(([x, y]) => toLonLat(grid, x, y)));
        }
      }
    }
    return {
      type: 'Feature',
      properties: { pressure: Number(shape.value) },
      geometry: { type: 'MultiLineString', coordinates: lines }
    };
  });

  return { type: 'FeatureCollection', features };
}

/** Pressure at a grid cell, for the label a contour cannot carry. */
export function sampleAt(grid: PressureGrid, lon: number, lat: number): number | null {
  const [w, s, e, n] = grid.bounds;
  if (lon < w || lon > e || lat < s || lat > n) return null;
  const x = Math.min(grid.width - 1, Math.floor(((lon - w) / (e - w)) * grid.width));
  const y = Math.min(grid.height - 1, Math.floor(((n - lat) / (n - s)) * grid.height));
  const v = grid.values[y * grid.width + x];
  return Number.isFinite(v) ? v : null;
}
