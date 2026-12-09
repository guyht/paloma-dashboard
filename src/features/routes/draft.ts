import { measure, toNm } from '../chart/Measure';

/**
 * A route being planned: the points tapped on the chart, before they are a
 * Signal K resource.
 *
 * Kept as pure functions over a point list so the drafting can be tested
 * without a map, and so an unsaved route cannot leak into the drawn ones.
 */

export type Point = [number, number];

export interface Leg {
  from: Point;
  to: Point;
  /** Nautical miles along this leg. */
  nm: number;
  /** Degrees true at the start of the leg. */
  bearing: number;
}

export interface Draft {
  name: string;
  points: Point[];
}

export function emptyDraft(name = 'Route'): Draft {
  return { name, points: [] };
}

export function addPoint(draft: Draft, point: Point): Draft {
  return { ...draft, points: [...draft.points, point] };
}

export function removeLast(draft: Draft): Draft {
  return { ...draft, points: draft.points.slice(0, -1) };
}

export function legs(draft: Draft): Leg[] {
  const out: Leg[] = [];
  for (let i = 0; i + 1 < draft.points.length; i++) {
    const m = measure(draft.points[i], draft.points[i + 1]);
    out.push({ from: draft.points[i], to: draft.points[i + 1], nm: toNm(m.metres), bearing: m.bearing });
  }
  return out;
}

/** Total distance along the route, in nautical miles. */
export function totalNm(draft: Draft): number {
  return legs(draft).reduce((sum, leg) => sum + leg.nm, 0);
}

/** True once there is a line worth drawing. */
export function isRoutable(draft: Draft): boolean {
  return draft.points.length >= 2;
}

/**
 * Hours to run the route at a speed, or null when the speed is unusable.
 *
 * Deliberately the *passage* time only - it is what a planner needs while
 * deciding between two plans, and tide or wind correction belongs on top.
 */
export function hoursAt(draft: Draft, knots: number): number | null {
  if (!Number.isFinite(knots) || knots <= 0) return null;
  const nm = totalNm(draft);
  return nm > 0 ? nm / knots : null;
}

/**
 * The Signal K route resource body.
 *
 * Routes are published as GeoJSON features, which is the shape the chart
 * already reads back, so a saved plan draws without a second code path.
 */
export function toRouteResource(draft: Draft) {
  return {
    name: draft.name,
    feature: {
      type: 'Feature' as const,
      properties: {},
      geometry: {
        type: 'LineString' as const,
        coordinates: draft.points.map(([lon, lat]) => [lon, lat])
      }
    }
  };
}

/** A stable, readable id: routes sort by time and a helm can tell two apart. */
export function routeId(at: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `paloma-${at.getFullYear()}${pad(at.getMonth() + 1)}${pad(at.getDate())}-${pad(at.getHours())}${pad(at.getMinutes())}`;
}

/** Where to save: absolute, because a relative path 404s under /paloma-dashboard/. */
export function routeUrl(id: string): string {
  return `/signalk/v2/api/resources/routes/${encodeURIComponent(id)}`;
}
