import { coordinates } from './telemetry';
import { validPoint } from './routes.svelte';
import type { Point } from './traffic';
export const coursePath = '/signalk/v2/api/vessels/self/navigation/course';
export interface Course {
  id: string;
  name: string;
  points: Point[];
  next?: Point;
  index: number;
}
export async function readCourse(
  signal: AbortSignal,
  previous: Course | null,
): Promise<Course | null> {
  const response = await fetch(coursePath, { signal, cache: 'no-store' });
  if (!response.ok) throw Error('Course unavailable');
  const { activeRoute, nextPoint } = await response.json();
  const next = coordinates(nextPoint?.position);
  if (!activeRoute)
    return next
      ? {
          id: '',
          name: nextPoint?.name || 'Destination',
          points: [],
          next,
          index: 0,
        }
      : null;
  const href = activeRoute.href;
  if (typeof href !== 'string' || !/^\/resources\/routes\/[\w:-]+$/.test(href))
    throw Error('Invalid active route');
  let points = previous?.id === href ? previous.points : undefined;
  if (!points) {
    const res = await fetch('/signalk/v2/api' + href, { signal });
    if (!res.ok) throw Error('Active route unavailable');
    const coords = (await res.json()).feature?.geometry?.coordinates;
    if (!Array.isArray(coords) || !coords.every(validPoint))
      throw Error('Invalid route geometry');
    points = coords;
  }
  return {
    id: href,
    name: activeRoute.name,
    points: points!,
    next,
    index: activeRoute.pointIndex,
  };
}
export async function activateRoute(id: string) {
  const res = await fetch(coursePath + '/activeRoute', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ href: '/resources/routes/' + id }),
    signal: AbortSignal.timeout(6000),
  });
  const result = await res.json();
  if (!res.ok || result.state !== 'COMPLETED')
    throw Error(result.message || 'Route activation refused');
}
