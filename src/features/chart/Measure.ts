import { bearing, distance } from '../../lib/geo/distance';

/**
 * Range and bearing between two points on the chart.
 *
 * The measurement is geodesic: at the scale a helm measures — a gap between
 * two headlands, a couple of miles — a flat approximation is close enough to
 * be misleading, and the numbers agree with the chart's own scale bar.
 */

export type LngLat = [number, number];

export interface Measurement {
  from: LngLat;
  to: LngLat;
  /** Metres between the points. */
  metres: number;
  /** Degrees true, from the first point to the second. */
  bearing: number;
}

const point = ([longitude, latitude]: LngLat) => ({ latitude, longitude });

/** Great-circle distance, through the shared helper so an anchor radius and a
 *  chart measurement can never drift apart. */
export function metresBetween(a: LngLat, b: LngLat): number {
  return distance(point(a), point(b));
}

/** Measure between two chart points, in the order they were tapped. */
export function measure(from: LngLat, to: LngLat): Measurement {
  const degrees = (bearing(point(from), point(to)) * 180) / Math.PI;
  return { from, to, metres: metresBetween(from, to), bearing: (degrees + 360) % 360 };
}

/** Nautical miles, which is what a helm thinks in. */
export function toNm(metres: number): number {
  return metres / 1852;
}

/** "2.31 nm" — two decimals under ten miles, one above, which is the precision
 *  the chart can actually support. */
export function formatNm(metres: number): string {
  const nm = toNm(metres);
  return nm >= 10 ? `${nm.toFixed(1)} nm` : `${nm.toFixed(2)} nm`;
}

/** "208°" with the cardinal, e.g. "208° SSW". */
export function formatBearing(degrees: number): string {
  const points = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
  const cardinal = points[Math.round(((degrees % 360) / 22.5)) % 16];
  return `${String(Math.round(degrees) % 360).padStart(3, '0')}° ${cardinal}`;
}

/** Metro-free label for the chart: "2.31 nm · 208° SSW". */
export function label(measurement: Measurement): string {
  return `${formatNm(measurement.metres)} · ${formatBearing(measurement.bearing)}`;
}

/** GeoJSON line for the chart source. */
export function lineFeature(measurement: Measurement) {
  return {
    type: 'Feature' as const,
    properties: {},
    geometry: {
      type: 'LineString' as const,
      coordinates: [measurement.from, measurement.to]
    }
  };
}

export { distance };
