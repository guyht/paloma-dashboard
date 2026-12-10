import { coordinates } from './telemetry';
import { leg, routeCoordinates } from './routes.svelte';
import type { Point } from './traffic';
export const coursePath = '/signalk/v2/api/vessels/self/navigation/course';
export interface Course {
  id: string;
  name: string;
  points: Point[];
  next?: Point;
  nextName?: string;
  arrivalRadius?: number;
  index?: number;
  afterNextNm?: number;
}
export async function readCourse(signal: AbortSignal): Promise<Course | null> {
  const response = await fetch(coursePath, { signal, cache: 'no-store' });
  if (!response.ok) throw Error('Course unavailable');
  const { activeRoute, nextPoint, arrivalCircle } = await response.json();
  const arrivalRadius =
    Number.isFinite(arrivalCircle) && arrivalCircle > 0
      ? arrivalCircle
      : undefined;
  const next = coordinates(nextPoint?.position);
  const nextName =
    typeof nextPoint?.name === 'string' ? nextPoint.name.trim() : undefined;
  if (!activeRoute)
    return next
      ? {
          id: '',
          name: '',
          nextName,
          arrivalRadius,
          points: [],
          next,
        }
      : null;
  const href = activeRoute.href;
  if (typeof href !== 'string' || !/^\/resources\/routes\/[\w:-]+$/.test(href))
    throw Error('Invalid active route');
  const res = await fetch('/signalk/v2/api' + href, {
    signal,
    cache: 'no-cache',
  });
  if (!res.ok) throw Error('Active route unavailable');
  const resource = await res.json();
  const points = routeCoordinates(resource);
  if (!points || points.length < 2) throw Error('Invalid route geometry');
  // Signal K numbers points in sailing order, including a reversed course.
  if (activeRoute.reverse === true) points.reverse();
  const index = activeRoute.pointIndex;
  const matches =
    Number.isInteger(index) &&
    index >= 0 &&
    index < points.length &&
    next &&
    points[index][0] === next[0] &&
    points[index][1] === next[1];
  let afterNextNm = 0;
  if (matches) {
    for (let i = index + 1; i < points.length; i++)
      afterNextNm += leg(points[i - 1], points[i]).nm;
  }
  return {
    id: href,
    name:
      [resource?.name, activeRoute.name].find(
        (value) => typeof value === 'string' && value.trim(),
      ) || 'Active route',
    nextName,
    arrivalRadius,
    points,
    next,
    index: matches ? index : undefined,
    afterNextNm: matches ? afterNextNm : undefined,
  };
}
export async function activateRoute(id: string) {
  return setCourseResource('activeRoute', '/resources/routes/' + id);
}
export async function goToWaypoint(id: string) {
  return setCourseResource('destination', '/resources/waypoints/' + id);
}
export async function isWaypointDestination(id: string) {
  const response = await fetch(coursePath, {
    cache: 'no-store',
    signal: AbortSignal.timeout(6000),
  });
  if (!response.ok) throw Error('Unable to verify the active destination');
  const course = await response.json();
  return course.nextPoint?.href === '/resources/waypoints/' + id;
}
async function setCourseResource(operation: string, href: string) {
  const res = await fetch(coursePath + '/' + operation, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ href }),
    signal: AbortSignal.timeout(6000),
  });
  const result = await res.json();
  if (!res.ok || result.state !== 'COMPLETED')
    throw Error(result.message || 'Course change refused');
}
