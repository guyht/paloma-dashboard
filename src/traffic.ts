import { projectCourse, formatLegDistance } from './navigation';
import { aisFixIsFresh, aisPositionState } from './ais-lifetime';
import { coordinates, formatReading, type Samples } from './telemetry';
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
export const recent = aisFixIsFresh;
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
): GeoJSON.FeatureCollection<GeoJSON.LineString | GeoJSON.Point> {
  const features: GeoJSON.Feature<GeoJSON.LineString | GeoJSON.Point>[] = [];
  if (minutes > 0) {
    for (const target of targets) {
      if (targetState(target, now) !== 'Moving') continue;
      const end = projectCourse(
        target.position,
        target.speed,
        target.course,
        minutes * 60,
      );
      if (!end) continue;
      features.push(
        {
          type: 'Feature',
          properties: { target: target.id, kind: 'course' },
          geometry: { type: 'LineString', coordinates: [target.position, end] },
        },
        {
          type: 'Feature',
          properties: { target: target.id, kind: 'endpoint' },
          geometry: { type: 'Point', coordinates: end },
        },
      );
      const { heading, course } = target;
      if (heading === undefined || course === undefined) continue;
      const difference = heading - course;
      const separation = Math.abs(
        Math.atan2(Math.sin(difference), Math.cos(difference)),
      );
      if (separation <= Math.PI / 18) continue;
      const headingEnd = projectCourse(
        target.position,
        target.speed,
        heading,
        minutes * 60,
      );
      if (headingEnd)
        features.push({
          type: 'Feature',
          properties: { target: target.id, kind: 'heading' },
          geometry: {
            type: 'LineString',
            coordinates: [target.position, headingEnd],
          },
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
    if (!position || aisPositionState(fix.time, now) === 'expired') continue;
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
function velocity(speed: number | undefined, course: number | undefined) {
  if (speed === 0) return { east: 0, north: 0 };
  if (speed === undefined || !Number.isFinite(speed) || speed < 0)
    return 'speed unavailable';
  if (course === undefined || !Number.isFinite(course))
    return 'course unavailable';
  return { east: speed * Math.sin(course), north: speed * Math.cos(course) };
}

interface RelativeMotion {
  range: number;
  bearing?: number;
  rangeRate?: number;
  seconds?: number;
  cpa?: number;
  reason?: string;
  trackCrossing?: { seconds: number; aheadMetres: number };
  track?: RelativeTrack;
}

export interface RelativeTrack {
  contact: { east: number; north: number };
  closest: { east: number; north: number };
  sixMinutes: { east: number; north: number };
}

// Local tangent plane, east/north metres. Courses are true radians and speeds m/s.
export function relativeMotion(
  own: Point,
  target: Point,
  ownSpeed?: number,
  ownCourse?: number,
  speed?: number,
  course?: number,
): RelativeMotion {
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
  const ownVelocity = velocity(ownSpeed, ownCourse);
  const contactVelocity = velocity(speed, course);
  if (typeof ownVelocity === 'string')
    return { range, bearing, reason: 'Own vessel ' + ownVelocity };
  if (typeof contactVelocity === 'string')
    return { range, bearing, reason: 'Contact ' + contactVelocity };
  const vx = contactVelocity.east - ownVelocity.east;
  const vy = contactVelocity.north - ownVelocity.north;
  const square = vx * vx + vy * vy;
  const radialProduct = east * vx + north * vy;
  // Positive range rate means the two vessels are getting farther apart.
  const rangeRate = range > 0 ? radialProduct / range : undefined;
  if (square < 0.0001)
    return { range, bearing, rangeRate, reason: 'Relative speed too low' };
  const seconds = Math.max(0, -radialProduct / square);
  const closest = { east: east + vx * seconds, north: north + vy * seconds };
  let trackCrossing: RelativeMotion['trackCrossing'];
  if (ownSpeed && ownCourse !== undefined) {
    const forwardEast = Math.sin(ownCourse);
    const forwardNorth = Math.cos(ownCourse);
    const acrossTrack = east * forwardNorth - north * forwardEast;
    const acrossSpeed = vx * forwardNorth - vy * forwardEast;
    if (Math.abs(acrossSpeed) > 1e-6) {
      const crossingSeconds = -acrossTrack / acrossSpeed;
      if (crossingSeconds > 0) {
        trackCrossing = {
          seconds: crossingSeconds,
          aheadMetres:
            (east + vx * crossingSeconds) * forwardEast +
            (north + vy * crossingSeconds) * forwardNorth,
        };
      }
    }
  }
  return {
    range,
    bearing,
    seconds,
    rangeRate,
    trackCrossing,
    cpa: Math.hypot(closest.east, closest.north),
    track: {
      contact: { east, north },
      closest,
      sixMinutes: { east: east + vx * 360, north: north + vy * 360 },
    },
  };
}

export const trafficPresetNames = {
  coastal: 'Coastal',
  inshore: 'Inshore',
  anchor: 'At anchor',
} as const;
export type TrafficPreset = keyof typeof trafficPresetNames;
export type TrafficAssessment = 'danger' | 'caution' | 'clear' | 'unknown';
export type TrafficOrder = 'priority' | 'cpa' | 'range' | 'seconds';

const approachLimits = {
  coastal: { danger: [0.2, 10], caution: [0.5, 20] },
  inshore: { danger: [0.1, 6], caution: [0.25, 12] },
} as const;
export const anchorTrafficRadii = [0.1, 0.3] as const;
const [anchoredDanger, anchoredCaution] = anchorTrafficRadii;
const crossingDistance = 0.5 * 1852;
const alertReleaseDistance = 0.05 * 1852;
const alertReleaseTime = 30_000;
const assessmentOrder: Record<TrafficAssessment, number> = {
  danger: 0,
  caution: 1,
  clear: 2,
  unknown: 3,
};
export const trafficAssessmentLabels: Record<TrafficAssessment, string> = {
  danger: 'Danger',
  caution: 'Caution',
  clear: 'Outside alert limits',
  unknown: 'Assessment unavailable',
};

export function trafficLimitSummary(
  preset: TrafficPreset,
  ownSpeed: number | undefined,
) {
  if (preset !== 'anchor' && usesAnchoredRange(ownSpeed))
    return 'Stationary · Closing traffic only · Danger <0.10 nm · Caution <0.30 nm';
  if (preset === 'anchor')
    return `Range · Danger <${anchoredDanger.toFixed(2)} nm · Caution <${anchoredCaution.toFixed(2)} nm`;
  const { danger, caution } = approachLimits[preset];
  return `CPA and TCPA · Danger <${danger[0].toFixed(2)} nm in <${danger[1]} min · Caution <${caution[0].toFixed(2)} nm in <${caution[1]} min`;
}

export function usesAnchoredRange(ownSpeed: number | undefined) {
  return (
    ownSpeed !== undefined && ownSpeed >= 0 && ownSpeed < (0.5 * 1852) / 3600
  );
}

// Use only fresh SOG samples to leave stationary mode. A single GPS wobble
// must not classify the whole marina as CPA threats. Never change the SOG
// displayed to the skipper or wait when there is clear headway.
export class TrafficMotion {
  private vessel = '';
  private movingSince?: number;
  private underway = false;

  sample(vessel: string, speed: number | undefined, time: number) {
    if (this.vessel !== vessel || speed === undefined || usesAnchoredRange(speed)) {
      this.vessel = vessel;
      this.movingSince = undefined;
      this.underway = !usesAnchoredRange(speed);
      return speed;
    }
    if (speed >= 1.5 * 1852 / 3600) this.underway = true;
    this.movingSince ??= time;
    if (time - this.movingSince >= 8000) this.underway = true;
    return this.underway ? speed : 0;
  }
}

export function nearbyTrackCrossing(
  metrics: RelativeMotion | undefined,
  preset: TrafficPreset,
  ownSpeed?: number,
  margin = 0,
) {
  if (preset === 'anchor' || usesAnchoredRange(ownSpeed)) return;
  const crossing = metrics?.trackCrossing;
  if (
    crossing &&
    Math.abs(crossing.aheadMetres) < crossingDistance + margin &&
    crossing.seconds < approachLimits[preset].caution[1] * 60
  )
    return crossing;
}

export function assessTraffic(
  metrics: RelativeMotion | undefined,
  state: ReturnType<typeof targetState>,
  preset: TrafficPreset,
  ownSpeed?: number,
  margin = 0,
): TrafficAssessment {
  if (!metrics || state === 'Stale fix' || state === 'Motion unknown')
    return 'unknown';
  if (preset === 'anchor' || usesAnchoredRange(ownSpeed)) {
    // The explicit anchor guard is a perimeter, even for a moored target.
    // At low SOG in the sailing presets a neighbouring berth isn't an approach.
    if (preset !== 'anchor') {
      if (state === 'Stationary') return 'clear';
      if (metrics.range === 0) return 'danger';
      if (metrics.rangeRate === undefined) return 'unknown';
      if (metrics.rangeRate >= 0) return 'clear';
    }
    if (metrics.range < anchoredDanger * 1852 + margin) return 'danger';
    if (metrics.range < anchoredCaution * 1852 + margin) return 'caution';
    return 'clear';
  }
  if (metrics.cpa === undefined || metrics.seconds === undefined)
    return 'unknown';
  if (
    (metrics.rangeRate ?? 0) > 0 &&
    metrics.range >= anchoredDanger * 1852 + margin
  )
    return 'clear';
  const limits = approachLimits[preset];
  const crossing = nearbyTrackCrossing(metrics, preset, ownSpeed, margin);
  const crossesCloseAhead = crossing && crossing.aheadMetres > 0;
  for (const level of ['danger', 'caution'] as const) {
    const [cpa, minutes] = limits[level];
    if (metrics.cpa < cpa * 1852 + margin && metrics.seconds < minutes * 60)
      return crossesCloseAhead ? 'danger' : level;
  }
  return crossesCloseAhead ? 'caution' : 'clear';
}

export const minutesToApproach = (seconds: number | undefined) =>
  seconds === undefined
    ? '—'
    : seconds === 0
      ? 'now'
      : seconds < 60
        ? '<1 min'
        : Math.round(seconds / 60) + ' min';
export function rangeTrend(rate: number | undefined) {
  if (rate === undefined) return '—';
  const knots = formatReading(Math.abs(rate), 'kn');
  if (knots === '0.0') return 'Steady · 0.0 kn';
  return (rate < 0 ? 'Closing' : 'Opening') + ' · ' + knots + ' kn';
}

export function formatTrafficDistance(metres: number | undefined) {
  return metres === undefined ? '—' : formatLegDistance(metres / 1852);
}

export function contactMotion(
  target: Target,
  now: number,
  own?: Point,
  speed?: number,
  course?: number,
) {
  if (!own || !recent(target.time, now)) return;
  return relativeMotion(
    own,
    target.position,
    speed,
    course,
    target.speed,
    target.course,
  );
}

export interface TrafficContact {
  target: Target;
  metrics?: RelativeMotion;
  assessment: TrafficAssessment;
  motion: ReturnType<typeof targetState>;
  holdingAlert?: boolean;
}

export function assessTrafficContacts(
  targets: Target[],
  now: number,
  own: Point | undefined,
  speed: number | undefined,
  course: number | undefined,
  preset: TrafficPreset = 'coastal',
): TrafficContact[] {
  // Near zero speed the GPS course can be absent or change with each fix.
  // Project moving targets against a fixed position for this assessment.
  const stopped = preset !== 'anchor' && usesAnchoredRange(speed);
  return targets.map((target) => {
    const metrics = contactMotion(target, now, own, stopped ? 0 : speed, course);
    const motion = targetState(target, now);
    return {
      target,
      metrics,
      motion,
      assessment: assessTraffic(metrics, motion, preset, speed),
    };
  });
}

export function sortTrafficContacts(
  contacts: TrafficContact[],
  order: TrafficOrder,
) {
  return [...contacts].sort((a, b) => {
    if (order === 'priority') {
      const difference =
        assessmentOrder[a.assessment] - assessmentOrder[b.assessment];
      if (difference) return difference;
      const secondsA = a.metrics?.seconds ?? Infinity;
      const secondsB = b.metrics?.seconds ?? Infinity;
      if (secondsA !== secondsB) return secondsA - secondsB;
    }
    const metric = order === 'priority' ? 'cpa' : order;
    const first = a.metrics?.[metric] ?? Infinity;
    const second = b.metrics?.[metric] ?? Infinity;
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

interface AlertState {
  assessment: TrafficAssessment;
  releaseSince?: number;
}

export class TrafficAlertStability {
  private levels = new Map<string, AlertState>();
  private scope = '';

  update(
    contacts: TrafficContact[],
    now: number,
    vessel: string,
    preset: TrafficPreset,
    speed?: number,
  ) {
    const scope = JSON.stringify([
      vessel,
      preset,
      preset === 'anchor' || usesAnchoredRange(speed),
    ]);
    if (this.scope !== scope) {
      this.levels.clear();
      this.scope = scope;
    }
    const next = new Map<string, AlertState>();
    const display = contacts.map((contact) => {
      const { target, assessment, metrics, motion } = contact;
      const previous = this.levels.get(target.id);
      if (
        !previous ||
        assessment === 'unknown' ||
        assessmentOrder[assessment] <= assessmentOrder[previous.assessment]
      ) {
        next.set(target.id, { assessment });
        return contact;
      }

      const buffered = assessTraffic(
        metrics,
        motion,
        preset,
        speed,
        alertReleaseDistance,
      );
      const canRelease =
        assessmentOrder[buffered] > assessmentOrder[previous.assessment];
      const releaseSince = canRelease
        ? Math.min(previous.releaseSince ?? now, now)
        : undefined;
      if (
        releaseSince !== undefined &&
        now - releaseSince >= alertReleaseTime
      ) {
        next.set(target.id, { assessment: buffered });
        return {
          ...contact,
          assessment: buffered,
          holdingAlert: buffered !== assessment,
        };
      }
      next.set(target.id, { assessment: previous.assessment, releaseSince });
      return {
        ...contact,
        assessment: previous.assessment,
        holdingAlert: true,
      };
    });
    this.levels = next;
    return display;
  }
}
