/**
 * Wind particles.
 *
 * The field is a coarse grid - 48 by 32 across the western Caribbean - so
 * particles sample it bilinearly rather than snapping to cells, and they carry
 * no state beyond a position and an age. Everything here is pure: the canvas
 * layer decides how they are drawn.
 */

export interface GridLike {
  width: number;
  height: number;
  values: Array<number | null>;
  /** Degrees the wind comes from; absent on layers that cannot animate. */
  directions?: Array<number | null>;
}

export type Bounds = [number, number, number, number];

export interface Vector {
  /** Knots eastward. */
  u: number;
  /** Knots northward. */
  v: number;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Fractional grid position for a lng/lat inside the bounds. */
export function gridPosition(bounds: Bounds, width: number, height: number, lon: number, lat: number) {
  const [west, south, east, north] = bounds;
  return {
    x: ((lon - west) / (east - west)) * (width - 1),
    y: ((lat - south) / (north - south)) * (height - 1)
  };
}

/** Bilinear sample of one channel; null where a corner has no reading. */
export function sample(values: Array<number | null>, width: number, height: number, fx: number, fy: number): number | null {
  const x = clamp(fx, 0, width - 1);
  const y = clamp(fy, 0, height - 1);
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const x1 = Math.min(x0 + 1, width - 1);
  const y1 = Math.min(y0 + 1, height - 1);
  const tx = x - x0;
  const ty = y - y0;

  const at = (cx: number, cy: number) => values[cy * width + cx];
  const a = at(x0, y0);
  const b = at(x1, y0);
  const c = at(x0, y1);
  const d = at(x1, y1);
  if (a === null || b === null || c === null || d === null) return null;

  const top = a + (b - a) * tx;
  const bottom = c + (d - c) * tx;
  return top + (bottom - top) * ty;
}

/**
 * Wind velocity at a grid cell.
 *
 * Direction is meteorological - the bearing the wind blows *from* - so the
 * motion vector points the opposite way. Getting this sign wrong would send
 * every particle upwind, which looks plausible and is exactly backwards.
 */
export function windVector(speedKn: number, fromDegrees: number): Vector {
  const radians = (fromDegrees * Math.PI) / 180;
  return { u: -speedKn * Math.sin(radians), v: -speedKn * Math.cos(radians) };
}

/** Sample the whole wind field for a position; null when the grid is unusable. */
export function windAt(grid: GridLike, bounds: Bounds, lon: number, lat: number): Vector | null {
  if (!grid.directions) return null;
  const { x, y } = gridPosition(bounds, grid.width, grid.height, lon, lat);
  const speed = sample(grid.values, grid.width, grid.height, x, y);
  const direction = sample(grid.directions, grid.width, grid.height, x, y);
  if (speed === null || direction === null) return null;
  return windVector(speed, direction);
}

/**
 * Move a point downwind for a time step.
 *
 * One knot is one nautical mile an hour, and a nautical mile is 1/60 of a
 * degree of latitude, so the arithmetic stays in degrees throughout.
 */
export function advect(lon: number, lat: number, vector: Vector, seconds: number): [number, number] {
  const hours = seconds / 3600;
  const north = vector.v * hours;
  const east = vector.u * hours;
  const dLat = north / 60;
  const dLon = east / (60 * Math.max(0.01, Math.cos((lat * Math.PI) / 180)));
  return [lon + dLon, lat + dLat];
}

/** True when a point sits outside the field, which is where particles are reborn. */
export function outside(bounds: Bounds, lon: number, lat: number): boolean {
  const [west, south, east, north] = bounds;
  return lon < west || lon > east || lat < south || lat > north;
}

/** A random point inside the bounds, for spawning. */
export function spawn(bounds: Bounds, random: () => number = Math.random): [number, number] {
  const [west, south, east, north] = bounds;
  return [west + random() * (east - west), south + random() * (north - south)];
}
