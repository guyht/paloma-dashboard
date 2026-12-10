import type { Point } from './traffic';

export const arrivalClock = new Intl.DateTimeFormat('en-GB', {
  weekday: 'short',
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'UTC',
});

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
  return projectDistance(start, bearing, speed * seconds);
}

function projectDistance(start: Point, bearing: number, metres: number): Point {
  const distance = metres / 6371008.8;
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

export function upwindLaylines(
  mark: Point,
  windFrom: number,
  angleDegrees: number,
  lengthMetres: number,
) {
  if (
    !Number.isFinite(angleDegrees) ||
    angleDegrees < 1 ||
    angleDegrees > 89 ||
    !Number.isFinite(windFrom) ||
    !Number.isFinite(lengthMetres) ||
    lengthMetres <= 0
  )
    return [];
  const angle = (angleDegrees * Math.PI) / 180;
  // Work backwards from the mark along each close-hauled course.
  return [
    {
      tack: 'port',
      end: projectDistance(mark, windFrom + angle + Math.PI, lengthMetres),
    },
    {
      tack: 'starboard',
      end: projectDistance(mark, windFrom - angle + Math.PI, lengthMetres),
    },
  ];
}

// Estimate time to the waypoint from the component of ground speed toward it.
export function waypointTravelSeconds(
  distanceNm: number,
  bearingDegrees: number,
  speed: number | undefined,
  courseRadians: number | undefined,
): number | undefined {
  if (
    !Number.isFinite(distanceNm) ||
    distanceNm <= 0 ||
    speed === undefined ||
    !Number.isFinite(speed) ||
    speed <= 0 ||
    courseRadians === undefined ||
    !Number.isFinite(courseRadians)
  )
    return;
  const closingSpeed =
    speed * Math.cos(courseRadians - (bearingDegrees * Math.PI) / 180);
  // A near-perpendicular track provides no meaningful arrival estimate.
  if (!(closingSpeed >= 0.05)) return;
  return (distanceNm * 1852) / closingSpeed;
}
