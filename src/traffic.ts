import { projectCourse } from './navigation';
import { coordinates, type Samples } from './telemetry';
export type Point = [number, number];
export interface Target {
  id: string;
  name: string;
  mmsi?: string;
  callsign?: string;
  shipType?: string;
  aisClass?: 'A' | 'B';
  lengthOverall?: number;
  beam?: number;
  currentDraft?: number;
  navigationState?: string;
  turnRate?: number;
  destination?: string;
  eta?: number;
  position: Point;
  positionSource?: string;
  time: number;
  speed?: number;
  speedTime?: number;
  course?: number;
  courseTime?: number;
  heading?: number;
}
const limit = 180000;
export function recent(time: number, now: number) {
  return now - time >= -2000 && now - time < limit;
}
export function targetState(target: Target, now: number) {
  if (!recent(target.time, now)) return 'Stale fix';
  if (target.speed === undefined || target.speed < 0) return 'Motion unknown';
  if (target.speed < (0.5 * 1852) / 3600) return 'Stationary';
  return target.course === undefined ? 'Motion unknown' : 'Moving';
}

export function courseVectors(
  targets: Target[],
  now: number,
  minutes: number,
): GeoJSON.FeatureCollection<GeoJSON.LineString> {
  const features: GeoJSON.Feature<GeoJSON.LineString>[] = [];
  if (minutes > 0) {
    for (const target of targets) {
      if (targetState(target, now) !== 'Moving') continue;
      const end = projectCourse(
        target.position,
        target.speed,
        target.course,
        minutes * 60,
      );
      if (end)
        features.push({
          type: 'Feature',
          properties: { target: target.id },
          geometry: { type: 'LineString', coordinates: [target.position, end] },
        });
    }
  }
  return { type: 'FeatureCollection', features };
}

function positiveMetres(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? value
    : undefined;
}

export function targetsFrom(
  samples: Record<string, Samples>,
  now: number,
): Target[] {
  const result: Target[] = [];
  for (const [id, fields] of Object.entries(samples)) {
    const fix = fields['navigation.position'];
    const position = coordinates(fix?.value);
    if (!position || now - fix.time > 30 * 60000) continue;
    function motion(path: string) {
      const node = fields[path];
      return node &&
        recent(node.time, now) &&
        typeof node.value === 'number' &&
        Number.isFinite(node.value)
        ? node.value
        : undefined;
    }
    function direction(path: string) {
      const angle = motion(path);
      return angle !== undefined && angle >= 0 && angle < 2 * Math.PI
        ? angle
        : undefined;
    }
    const speed = motion('navigation.speedOverGround');
    const text = (value: unknown) =>
      typeof value === 'string' ? value.trim() || undefined : undefined;
    const type = fields['design.aisShipType']?.value as {
      name?: unknown;
    } | null;
    const aisClass = text(fields['sensors.ais.class']?.value)?.toUpperCase();
    const ident = String(fields.mmsi?.value ?? '');
    const length = fields['design.length']?.value as {
      overall?: unknown;
    } | null;
    const draft = fields['design.draft']?.value as { current?: unknown } | null;
    const state = fields['navigation.state'];
    const reportedEta = text(fields['navigation.destination.eta']?.value);
    const eta =
      reportedEta && /(?:Z|[+-]\d{2}:\d{2})$/i.test(reportedEta)
        ? Date.parse(reportedEta)
        : NaN;
    result.push({
      id,
      name: text(fields.name?.value) ?? id.replace(/^vessels\./, ''),
      mmsi: /^\d{9}$/.test(ident) ? ident : id.match(/:mmsi:(\d{9})$/)?.[1],
      navigationState:
        state && recent(state.time, now) ? text(state.value) : undefined,
      turnRate: motion('navigation.rateOfTurn'),
      destination: text(fields['navigation.destination.commonName']?.value),
      eta: Number.isFinite(eta) ? eta : undefined,
      lengthOverall: positiveMetres(length?.overall),
      beam: positiveMetres(fields['design.beam']?.value),
      currentDraft: positiveMetres(draft?.current),
      callsign: text(fields['communication.callsignVhf']?.value),
      aisClass: aisClass === 'A' || aisClass === 'B' ? aisClass : undefined,
      shipType:
        text(fields['design.aisShipType.name']?.value) ?? text(type?.name),
      position,
      positionSource: fix.source,
      time: fix.time,
      speedTime: fields['navigation.speedOverGround']?.time,
      courseTime: fields['navigation.courseOverGroundTrue']?.time,
      speed: speed !== undefined && speed >= 0 ? speed : undefined,
      course: direction('navigation.courseOverGroundTrue'),
      heading: direction('navigation.headingTrue'),
    });
  }
  return result;
}
// Local tangent plane, east/north metres. Courses are true radians and speeds m/s.
export function relativeMotion(
  own: Point,
  target: Point,
  ownSpeed?: number,
  ownCourse?: number,
  speed?: number,
  course?: number,
) {
  const rad = Math.PI / 180,
    earth = 6371008.8;
  const east =
    (((target[0] - own[0] + 540) % 360) - 180) *
    rad *
    earth *
    Math.cos(((target[1] + own[1]) * rad) / 2);
  const north = (target[1] - own[1]) * rad * earth;
  const range = Math.hypot(east, north);
  const bearing =
    range > 0 ? (Math.atan2(east, north) / rad + 360) % 360 : undefined;
  if (
    ownSpeed === undefined ||
    speed === undefined ||
    speed < 0 ||
    ownSpeed < 0 ||
    (ownSpeed > 0 && ownCourse === undefined) ||
    (speed > 0 && course === undefined)
  )
    return { range, bearing };
  // A zero-speed report contributes no velocity, even without a course.
  const vx =
    speed * Math.sin(course ?? 0) - ownSpeed * Math.sin(ownCourse ?? 0);
  const vy =
    speed * Math.cos(course ?? 0) - ownSpeed * Math.cos(ownCourse ?? 0);
  const square = vx * vx + vy * vy;
  const radialProduct = east * vx + north * vy;
  // Positive range rate means the two vessels are getting farther apart.
  const rangeRate = range > 0 ? radialProduct / range : undefined;
  if (square < 0.0001) return { range, bearing, rangeRate };
  const seconds = Math.max(0, -radialProduct / square);
  return {
    range,
    bearing,
    seconds,
    rangeRate,
    cpa: Math.hypot(east + vx * seconds, north + vy * seconds),
  };
}

export type TrafficOrder = 'cpa' | 'range' | 'seconds';

export function trafficList(
  targets: Target[],
  now: number,
  own: Point | undefined,
  speed: number | undefined,
  course: number | undefined,
  order: TrafficOrder,
) {
  const rows = targets.map((target) => ({
    target,
    metrics:
      own && recent(target.time, now)
        ? relativeMotion(
            own,
            target.position,
            speed,
            course,
            target.speed,
            target.course,
          )
        : undefined,
  }));
  return rows.sort((a, b) => {
    const first = a.metrics?.[order] ?? Infinity;
    const second = b.metrics?.[order] ?? Infinity;
    if (first !== second) return first - second;
    const rangeA = a.metrics?.range ?? Infinity;
    const rangeB = b.metrics?.range ?? Infinity;
    if (rangeA !== rangeB) return rangeA - rangeB;
    return (
      a.target.name.localeCompare(b.target.name) ||
      a.target.id.localeCompare(b.target.id)
    );
  });
}
