import { projectDistance } from './navigation';
import type { Point } from './traffic';
import { coordinates } from './telemetry';

const plugin = '/plugins/hoekens-anchor-alarm';
const vessel = '/signalk/v1/api/vessels/self';
export interface Watch {
  id: string;
  droppedAt: string;
  position: [number, number];
  radius?: number;
  customBoundary?: { name: 'Polygon' | 'Sector'; ring: Point[] };
  distance?: number;
  distanceTime: number;
  bearingToAnchor?: { degrees: number; time: number };
  alert?: string;
  alertLevel?: 'warn' | 'alert' | 'alarm' | 'emergency';
}
export function customBoundary(position: Point, zone: unknown): Watch['customBoundary'] {
  if (!zone || typeof zone !== 'object' || !('type' in zone)) return;
  const project = (bearing: number, metres: number) =>
    projectDistance(position, bearing * Math.PI / 180, metres);
  if (zone.type === 'polygon' && 'vertices' in zone && Array.isArray(zone.vertices)) {
    if (zone.vertices.length < 3 || zone.vertices.length > 24) return;
    const ring: Point[] = [];
    for (const vertex of zone.vertices) {
      if (!Number.isFinite(vertex?.bearing) || !Number.isFinite(vertex?.distance) || vertex.distance <= 0) return;
      ring.push(project(vertex.bearing, vertex.distance));
    }
    return { name: 'Polygon', ring: [...ring, ring[0]] };
  }
  if (zone.type === 'sector' && 'startAngle' in zone && 'endAngle' in zone && 'radius' in zone) {
    const { startAngle, endAngle, radius } = zone;
    if (typeof startAngle !== 'number' || typeof endAngle !== 'number' || typeof radius !== 'number' ||
        ![startAngle, endAngle, radius].every(Number.isFinite) || radius <= 0) return;
    const arc = ((endAngle - startAngle) % 360 + 360) % 360;
    if (!arc) return;
    const steps = Math.ceil(arc / 5);
    const ring = [position];
    for (let i = 0; i <= steps; i++) ring.push(project(startAngle + arc * i / steps, radius));
    return { name: 'Sector', ring: [...ring, position] };
  }
}

export async function readWatch(signal: AbortSignal): Promise<Watch | null> {
  const request = { signal, cache: 'no-store' as const };
  const response = await fetch(plugin + '/sessions', request);
  if (!response.ok) throw Error('Anchor provider unavailable');
  const { sessions } = await response.json();
  if (!Array.isArray(sessions)) throw Error('Invalid anchor sessions');
  const session = sessions.find((s) => !s.raisedAt);
  if (!session) return null;
  const [geometry, notification] = await Promise.all([
    fetch(vessel + '/navigation/anchor', request),
    fetch(vessel + '/notifications/navigation/anchor', request),
  ]);
  if (!geometry.ok || (!notification.ok && notification.status !== 404))
    throw Error('Anchor readings unavailable');
  const data = await geometry.json();
  const node = notification.ok ? await notification.json() : null;
  const notice = node?.$source === 'hoekens-anchor-alarm' ? node.value : null;
  const level = notice?.state;
  const alertLevel = level === 'warn' || level === 'alert' || level === 'alarm' || level === 'emergency'
    ? level as Watch['alertLevel']
    : undefined;
  const position = coordinates(data.position?.value);
  if (
    data.state?.value !== 'on' ||
    data.state.$source !== 'hoekens-anchor-alarm' ||
    !position
  )
    throw Error('Waiting for anchor position');
  const zone = data.watchZone?.value;
  const bearing = data.bearingTrue;
  return {
    bearingToAnchor:
      bearing?.$source === 'hoekens-anchor-alarm' && Number.isFinite(bearing.value) &&
      data.distanceFromBow?.value !== 0
        ? { degrees: bearing.value * 180 / Math.PI, time: Date.parse(bearing.timestamp) }
        : undefined,
    id: session.id,
    droppedAt: session.droppedAt,
    position,
    customBoundary: customBoundary(position, zone),
    radius:
      zone?.type === 'circle' && Number.isFinite(zone.radius) && zone.radius > 0
        ? zone.radius
        : undefined,
    distance: Number.isFinite(data.currentRadius?.value) && data.currentRadius.value >= 0
      ? data.currentRadius.value
      : undefined,
    distanceTime: Date.parse(data.currentRadius?.timestamp),
    alert: alertLevel && typeof notice.message === 'string' ? notice.message : undefined,
    alertLevel,
  };
}

export async function commandWatch(
  action: 'dropAnchor' | 'setZone' | 'raiseAnchor',
  radius: number,
) {
  const response = await fetch(plugin + '/' + action, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(
      action === 'raiseAnchor' ? {} : { zone: { type: 'circle', radius } },
    ),
    signal: AbortSignal.timeout(6000),
  });
  if (!response.ok)
    throw Error('Anchor command refused (HTTP ' + response.status + ')');
  const result = await response.json();
  if (result.statusCode !== 200 || result.state !== 'COMPLETED')
    throw Error(result.message || 'Anchor provider declined command');
}
