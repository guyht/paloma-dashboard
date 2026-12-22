import { formatTrafficDistance, type TrafficContact } from './traffic';

interface Rectangle {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

interface Candidate {
  contact: TrafficContact;
  point: { x: number; y: number };
}

function boxesOverlap(a: Rectangle, b: Rectangle) {
  return (
    a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top
  );
}

function labelPriority(candidate: Candidate) {
  const assessment = candidate.contact.assessment;
  return assessment === 'danger' ? 0 : assessment === 'caution' ? 1 : 2;
}

function contactLabel(
  candidate: Candidate,
  scaleNm: number,
  rangeOnly: boolean,
) {
  const { target, assessment, metrics, motion } = candidate.contact;
  if (assessment === 'danger' || assessment === 'caution') {
    const measure =
      rangeOnly || metrics?.cpa === undefined
        ? `range ${formatTrafficDistance(metrics?.range)}`
        : `CPA ${formatTrafficDistance(metrics.cpa)}`;
    return `${target.name} · ${measure}`;
  }
  if (motion === 'Motion unknown' || motion === 'Stale fix') return;
  const limit = motion === 'Stationary' ? 1 : target.aisClass === 'B' ? 1.5 : 3;
  if (scaleNm <= limit) return target.name;
}

export function placeTrafficChartLabels(
  candidates: Candidate[],
  scaleNm: number,
  bounds: Rectangle,
  obstacles: Rectangle[],
  measureWidth: (text: string) => number,
  rangeOnly = false,
) {
  const placed: {
    contact: TrafficContact;
    text: string;
    offset: [number, number];
  }[] = [];
  const occupied = [...obstacles];
  const ordered = [...candidates].sort(
    (a, b) =>
      labelPriority(a) - labelPriority(b) ||
      (a.contact.metrics?.seconds ?? Infinity) -
        (b.contact.metrics?.seconds ?? Infinity) ||
      a.contact.target.name.localeCompare(b.contact.target.name),
  );
  for (const candidate of ordered) {
    const { x, y } = candidate.point;
    if (
      x < bounds.left ||
      x > bounds.right ||
      y < bounds.top ||
      y > bounds.bottom
    )
      continue;
    const text = contactLabel(candidate, scaleNm, rangeOnly);
    if (!text) continue;
    const width = measureWidth(text) + 16;
    const height = 24;
    const right = {
      left: x + 17,
      right: x + 17 + width,
      top: y - height / 2,
      bottom: y + height / 2,
    };
    const left = {
      left: x - 17 - width,
      right: x - 17,
      top: right.top,
      bottom: right.bottom,
    };
    const above = {
      left: x - width / 2,
      right: x + width / 2,
      top: y - 20 - height,
      bottom: y - 20,
    };
    const below = {
      left: above.left,
      right: above.right,
      top: y + 20,
      bottom: y + 20 + height,
    };
    const farAbove = { ...above, top: above.top - 18, bottom: above.bottom - 18 };
    const farBelow = { ...below, top: below.top + 18, bottom: below.bottom + 18 };
    const box = [right, left, above, below, farAbove, farBelow].find(
      (rectangle) =>
        rectangle.left >= bounds.left &&
        rectangle.right <= bounds.right &&
        rectangle.top >= bounds.top &&
        rectangle.bottom <= bounds.bottom &&
        occupied.every((obstacle) => !boxesOverlap(rectangle, obstacle)),
    );
    if (!box) continue;
    occupied.push(box);
    placed.push({
      contact: candidate.contact,
      text,
      offset: [(box.left + box.right) / 2 - x, (box.top + box.bottom) / 2 - y],
    });
  }
  return placed;
}
