import { coordinates, type Samples } from './telemetry';
export type Point = [number, number];
export interface Target {
  id: string;
  name: string;
  position: Point;
  time: number;
  speed?: number;
  course?: number;
}
const limit = 180000;
export function recent(time: number, now: number) {
  return now - time >= -2000 && now - time < limit;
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
    result.push({
      id,
      name: String(fields.name?.value || id.replace(/^vessels\./, '')),
      position,
      time: fix.time,
      speed: motion('navigation.speedOverGround'),
      course: motion('navigation.courseOverGroundTrue'),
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
  if (
    ownSpeed === undefined ||
    speed === undefined ||
    ownCourse === undefined ||
    course === undefined
  )
    return { range };
  const vx = speed * Math.sin(course) - ownSpeed * Math.sin(ownCourse),
    vy = speed * Math.cos(course) - ownSpeed * Math.cos(ownCourse);
  const square = vx * vx + vy * vy;
  if (square < 0.0001) return { range };
  const seconds = Math.max(0, -(east * vx + north * vy) / square);
  return {
    range,
    seconds,
    cpa: Math.hypot(east + vx * seconds, north + vy * seconds),
  };
}
