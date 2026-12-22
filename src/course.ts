import { signalK } from './signal-k';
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
  nextHref?: string;
  arrivalRadius?: number;
  index?: number;
  afterNextNm?: number;
}
export async function readCourse(signal: AbortSignal): Promise<Course | null> {
  const response = await signalK.request(coursePath, { signal, cache: 'no-store' });
  if (!response.ok) throw Error('Course unavailable');
  const { activeRoute, nextPoint, arrivalCircle } = await response.json();
  const arrivalRadius =
    Number.isFinite(arrivalCircle) && arrivalCircle > 0
      ? arrivalCircle
      : undefined;
  const nextHref =
    typeof nextPoint?.href === 'string' ? nextPoint.href : undefined;
  const next = coordinates(nextPoint?.position);
  const nextName =
    typeof nextPoint?.name === 'string' ? nextPoint.name.trim() : undefined;
  if (!activeRoute)
    return next || (nextHref && /^\/resources\/waypoints\/[\w:-]+$/.test(nextHref))
      ? {
          id: '',
          name: '',
          nextName,
          nextHref,
          arrivalRadius,
          points: [],
          next,
        }
      : null;
  const href = activeRoute.href;
  if (typeof href !== 'string' || !/^\/resources\/routes\/[\w:-]+$/.test(href))
    throw Error('Invalid active route');
  const res = await signalK.request('/signalk/v2/api' + href, {
    signal,
    cache: 'no-cache',
  });
  if (!res.ok) throw Error('Active route unavailable');
  const resource = await res.json();
  const points = routeCoordinates(resource);
  const name = [resource?.name, activeRoute.name].find(
    (value) => typeof value === 'string' && value.trim(),
  ) || 'Active route';
  if (!points || points.length < 2) return { id: href, name, points: [] };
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
    name,
    nextName,
    nextHref,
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
export async function goToWaypoint(id: string, arrivalCircle?: number) {
  if (
    arrivalCircle !== undefined &&
    (!Number.isFinite(arrivalCircle) || arrivalCircle <= 0)
  )
    throw Error('Arrival radius must be positive');
  return setCourseResource(
    'destination',
    '/resources/waypoints/' + id,
    arrivalCircle,
  );
}
export async function currentCourseState() {
  const response = await signalK.request(coursePath, {
    cache: 'no-store',
    signal: AbortSignal.timeout(6000),
  });
  if (!response.ok) throw Error('Unable to verify the active destination');
  return response.json();
}
export async function isWaypointDestination(id: string) {
  return (
    (await currentCourseState()).nextPoint?.href ===
    '/resources/waypoints/' + id
  );
}
export async function clearActiveCourse(
  collection: 'routes' | 'waypoints',
  id: string,
) {
  const course = await currentCourseState();
  const expected = '/resources/' + collection + '/' + id;
  if (collection === 'routes') {
    if (course.activeRoute?.href !== expected)
      throw Error('The active route has changed.');
  } else if (course.activeRoute || course.nextPoint?.href !== expected) {
    throw Error('The active destination has changed.');
  }
  const response = await signalK.request(coursePath, {
    method: 'DELETE',
    signal: AbortSignal.timeout(6000),
  });
  await confirmCourseChange(response);
}
async function setCourseResource(
  operation: string,
  href: string,
  arrivalCircle?: number,
) {
  const res = await signalK.request(coursePath + '/' + operation, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ href, arrivalCircle }),
    signal: AbortSignal.timeout(6000),
  });
  await confirmCourseChange(res);
}
async function confirmCourseChange(res: Response) {
  const result = await res.json();
  if (!res.ok || result.state !== 'COMPLETED')
    throw Error(result.message || 'Course change refused');
}
