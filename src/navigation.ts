import type { Point } from './traffic';

// Project motion over ground on a sphere. Preserve longitude continuity for MapLibre.
export function projectCourse(
  start: Point,
  speed: number | undefined,
  bearing: number | undefined,
  seconds: number,
): Point | undefined {
  if (
    speed === undefined ||
    bearing === undefined ||
    !Number.isFinite(speed) ||
    !Number.isFinite(bearing) ||
    speed <= 0
  )
    return;
  const distance = (speed * seconds) / 6371008.8;
  const rad = Math.PI / 180;
  const lat = start[1] * rad;
  const sine =
    Math.sin(lat) * Math.cos(distance) +
    Math.cos(lat) * Math.sin(distance) * Math.cos(bearing);
  const endLat = Math.asin(Math.max(-1, Math.min(1, sine)));
  const deltaLon = Math.atan2(
    Math.sin(bearing) * Math.sin(distance) * Math.cos(lat),
    Math.cos(distance) - Math.sin(lat) * Math.sin(endLat),
  );
  return [start[0] + deltaLon / rad, endLat / rad];
}
