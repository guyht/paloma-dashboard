import { signalK } from './signal-k';
import { nearLongitude } from './navigation';
import { resourceId } from './resource-id';
import type { Point } from './traffic';
export interface RouteSnapMark {
  name: string;
  position: Point;
}
export interface Resource {
  name: string;
  feature: {
    type: 'Feature';
    properties: Record<string, unknown>;
    geometry: { type: string; coordinates: unknown };
  };
  [key: string]: unknown;
}
export function waypointResource(name: string, point: Point): Resource {
  return {
    name,
    feature: {
      type: 'Feature',
      properties: {},
      geometry: { type: 'Point', coordinates: point },
    },
  };
}
const base = '/signalk/v2/api/resources/';
export async function listResources(
  collection: 'routes' | 'waypoints',
): Promise<Record<string, Resource>> {
  const res = await signalK.request(base + collection, {
    cache: 'no-store',
    signal: AbortSignal.timeout(6000),
  });
  if (!res.ok)
    throw Error('Resource catalogue unavailable (' + res.status + ')');
  const catalogue = await res.json();
  if (!catalogue || typeof catalogue !== 'object' || Array.isArray(catalogue) ||
      Object.values(catalogue).some(item => !item || typeof item !== 'object' || Array.isArray(item)))
    throw Error('Resource catalogue format unavailable');
  return catalogue;
}
export async function putResource(
  collection: 'routes' | 'waypoints',
  id: string,
  resource: Resource,
) {
  const res = await signalK.request(base + collection + '/' + encodeURIComponent(id), {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(resource),
    signal: AbortSignal.timeout(6000),
  }).catch(() => {
    throw Error('Save unconfirmed. Check the connection and retry.');
  });
  if (!res.ok) throw Error('Save refused (HTTP ' + res.status + ')');
  const result = await res.json().catch(() => null);
  if (result?.state !== 'COMPLETED')
    throw Error(result?.message || 'Save unconfirmed. Check the connection and retry.');
}
export async function removeWaypoint(id: string) {
  const res = await signalK.request(base + 'waypoints/' + encodeURIComponent(id), {
    method: 'DELETE',
    signal: AbortSignal.timeout(6000),
  });
  if (!res.ok) throw Error('Delete refused (HTTP ' + res.status + ')');
  const result = await res.json();
  if (result.state !== 'COMPLETED')
    throw Error(result.message || 'Delete unconfirmed');
}
export function validPoint(p: unknown): p is Point {
  return (
    Array.isArray(p) &&
    p.length >= 2 &&
    Number.isFinite(p[0]) &&
    Number.isFinite(p[1]) &&
    Math.abs(p[0]) <= 180 &&
    Math.abs(p[1]) <= 90
  );
}
export function routeCoordinates(resource?: Resource): Point[] | undefined {
  const geometry = resource?.feature?.geometry;
  const coords = geometry?.coordinates;
  if (
    geometry?.type === 'LineString' &&
    Array.isArray(coords) &&
    coords.every(validPoint)
  )
    return coords;
}
export function waypointPosition(resource?: Resource): Point | undefined {
  const geometry = resource?.feature?.geometry;
  if (geometry?.type === 'Point' && validPoint(geometry.coordinates))
    return geometry.coordinates;
}
export function waypointLocations(waypoints: Record<string, Resource>) {
  const locations = new Map<string, RouteSnapMark>();
  for (const waypoint of Object.values(waypoints)) {
    const position = waypointPosition(waypoint);
    if (!position) continue;
    const [lng, lat] = position;
    const key = [lng, lat].toString();
    const name = typeof waypoint.name === 'string' ? waypoint.name.trim() : '';
    if (!name) continue;
    const previous = locations.get(key);
    if (previous) previous.name += ' / ' + name;
    else locations.set(key, { name, position: [lng, lat] });
  }
  return locations;
}
export function leg(a: Point, b: Point) {
  if (a[1] === b[1] && Math.abs(a[1]) === 90) return { nm: 0, bearing: 0 };
  const radians = Math.PI / 180;
  const lat1 = a[1] * radians,
    lat2 = b[1] * radians,
    lon = (nearLongitude(b[0], a[0]) - a[0]) * radians;
  const h =
    Math.sin((lat2 - lat1) / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(lon / 2) ** 2;
  return {
    nm: (6371008.8 * 2 * Math.asin(Math.sqrt(Math.min(1, h)))) / 1852,
    bearing:
      (Math.atan2(
        Math.sin(lon) * Math.cos(lat2),
        Math.cos(lat1) * Math.sin(lat2) -
          Math.sin(lat1) * Math.cos(lat2) * Math.cos(lon),
      ) /
        radians +
        360) %
      360,
  };
}
export class RouteEditor {
  points = $state<Point[]>([]);
  loadedPoints = $state.raw<Point[]>([]);
  name = $state('New route');
  id = $state('');
  private pendingRouteId = $state('');
  selected = $state(-1);
  operation = $state<'append' | 'move' | 'insert'>('append');
  history = $state<Point[][]>([]);
  busy = $state(false);
  future = $state<Point[][]>([]);
  original = $state.raw<Resource>();
  draftNotice = $state('');
  restoreDraft(key: string) {
    try {
      const stored = sessionStorage.getItem(key);
      if (!stored) return;
      const draft = JSON.parse(stored);
      if (
        typeof draft?.name !== 'string' ||
        !Array.isArray(draft.points) ||
        !draft.points.every(validPoint)
      )
        return;
      this.name = draft.name;
      this.points = draft.points;
      if (
        Number.isInteger(draft.selected) &&
        draft.selected >= 0 &&
        draft.selected < draft.points.length
      )
        this.selected = draft.selected;
      this.loadedPoints = $state.snapshot(this.points);
      if (
        typeof draft.pendingRouteId === 'string' &&
        /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(draft.pendingRouteId)
      )
        this.pendingRouteId = draft.pendingRouteId;
      this.draftNotice = this.pendingRouteId
        ? 'Draft recovered after an unconfirmed save. Save route retries the same route.'
        : 'Draft recovered in this tab. Save route creates a new route.';
    } catch {
      // Storage may be disabled or contain an incomplete record.
    }
  }
  persistDraft(key: string) {
    try {
      if (this.dirty) {
        sessionStorage.setItem(
          key,
          JSON.stringify({
            name: this.name,
            points: this.points,
            selected: this.selected,
            pendingRouteId: this.pendingRouteId || undefined,
          }),
        );
      } else {
        sessionStorage.removeItem(key);
      }
    } catch {
      this.draftNotice =
        'Tab storage unavailable. Save the route before refreshing.';
    }
  }
  get dirty() {
    const saved = this.original?.feature.geometry.coordinates ?? [];
    return (
      this.name !== (this.original?.name ?? 'New route') ||
      !Array.isArray(saved) ||
      saved.length !== this.points.length ||
      this.points.some(
        (point, i) => point[0] !== saved[i][0] || point[1] !== saved[i][1],
      )
    );
  }
  load(id = '', resource?: Resource) {
    const coords = routeCoordinates(resource);
    if (resource && !coords) throw Error('Unsupported route geometry');
    this.draftNotice = '';
    this.pendingRouteId = '';
    this.original = resource;
    this.id = id;
    this.name = resource?.name ?? 'New route';
    this.points = Array.isArray(coords) ? structuredClone(coords) : [];
    this.loadedPoints = $state.snapshot(this.points);
    this.selected = -1;
    this.history = [];
    this.future = [];
    this.operation = 'append';
  }
  replace(next: Point[]) {
    this.future = [];
    this.history = [...this.history.slice(-49), $state.snapshot(this.points)];
    this.points = next;
  }
  removePoint(index = this.selected) {
    if (this.busy || index < 0 || index >= this.points.length) return;
    this.replace(this.points.filter((_, i) => i !== index));
    this.selected = -1;
    this.operation = 'append';
  }
  reorderPoint(from: number, to: number) {
    if (
      this.busy ||
      from < 0 ||
      from >= this.points.length ||
      to < 0 ||
      to >= this.points.length
    )
      return;
    const next = [...this.points];
    const [point] = next.splice(from, 1);
    next.splice(to, 0, point);
    this.replace(next);
    this.selected = to;
    this.operation = 'append';
  }
  place(p: Point) {
    if (this.busy) return;
    const next = [...this.points];
    const i = this.selected;
    if (i >= 0 && this.operation === 'move') next[i] = p;
    else if (i >= 0 && this.operation === 'insert') {
      next.splice(i + 1, 0, p);
      this.selected++;
    } else {
      next.push(p);
      this.selected = next.length - 1;
    }
    this.replace(next);
    this.operation = 'append';
  }
  undo() {
    const last = this.history.at(-1);
    if (last) {
      this.future = [...this.future, $state.snapshot(this.points)];
      this.points = last;
      this.history = this.history.slice(0, -1);
      this.selected = -1;
      this.operation = 'append';
    }
  }
  redo() {
    const next = this.future.at(-1);
    if (!next) return;
    this.history = [...this.history, $state.snapshot(this.points)];
    this.points = next;
    this.future = this.future.slice(0, -1);
    this.selected = -1;
    this.operation = 'append';
  }
  async save(copy = false) {
    this.busy = true;
    try {
      if ((copy || !this.id) && !this.pendingRouteId) this.pendingRouteId = resourceId();
      const id = copy ? this.pendingRouteId : this.id || this.pendingRouteId;
      const data: Resource = {
        ...this.original,
        name: this.name.trim() + (copy ? ' copy' : ''),
        feature: {
          ...this.original?.feature,
          type: 'Feature',
          properties: this.original?.feature.properties ?? {},
          geometry: {
            type: 'LineString',
            coordinates: $state.snapshot(this.points),
          },
        },
      };
      delete data.timestamp;
      delete data.$source;
      await putResource('routes', id, data);
      this.id = id;
      this.pendingRouteId = '';
      this.draftNotice = '';
      this.original = data;
      this.name = data.name;
      this.history = [];
      this.future = [];
      return data;
    } finally {
      this.busy = false;
    }
  }
}
