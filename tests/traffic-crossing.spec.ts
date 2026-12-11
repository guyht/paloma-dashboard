import { expect, test } from '@playwright/test';
import {
  assessTraffic,
  nearbyTrackCrossing,
  relativeMotion,
  type Point,
} from '../src/traffic';

const metresPerDegree = (Math.PI * 6371008.8) / 180;
const own: Point = [0, 0];
const contact = (east: number, north: number): Point => [
  east / metresPerDegree,
  north / metresPerDegree,
];
const headingEast = Math.PI / 2;

test('escalate a close crossing ahead by one level', () => {
  const crossing = relativeMotion(
    own,
    contact(-1000, 1100),
    3,
    0,
    5,
    headingEast,
  );
  expect(crossing.cpa).toBeCloseTo(429, 0);
  expect(crossing.trackCrossing?.seconds).toBeCloseTo(200);
  expect(crossing.trackCrossing?.aheadMetres).toBeCloseTo(500);
  expect(assessTraffic(crossing, 'Moving', 'coastal', 3)).toBe('danger');
  expect(assessTraffic(crossing, 'Moving', 'inshore', 3)).toBe('danger');

  const wider = relativeMotion(own, contact(-1000, 1450), 3, 0, 5, headingEast);
  expect(assessTraffic(wider, 'Moving', 'inshore', 3)).toBe('caution');
  expect(assessTraffic(wider, 'Moving', 'anchor', 3)).toBe('clear');
  expect(nearbyTrackCrossing(wider, 'anchor', 3)).toBeUndefined();
});

test('keep nominal levels for crossings astern, too distant or beyond the preset horizon', () => {
  const astern = relativeMotion(own, contact(-1000, 100), 3, 0, 5, headingEast);
  expect(nearbyTrackCrossing(astern, 'coastal', 3)?.aheadMetres).toBeCloseTo(
    -500,
  );
  expect(assessTraffic(astern, 'Moving', 'coastal', 3)).toBe('caution');

  const farAhead = relativeMotion(
    own,
    contact(-1000, 1600),
    3,
    0,
    5,
    headingEast,
  );
  expect(farAhead.trackCrossing?.aheadMetres).toBeCloseTo(1000);
  expect(nearbyTrackCrossing(farAhead, 'coastal', 3)).toBeUndefined();
  expect(assessTraffic(farAhead, 'Moving', 'coastal', 3)).toBe('caution');

  const later = relativeMotion(own, contact(-5000, 3500), 3, 0, 5, headingEast);
  expect(nearbyTrackCrossing(later, 'coastal', 3)).toBeDefined();
  expect(nearbyTrackCrossing(later, 'inshore', 3)).toBeUndefined();
  expect(assessTraffic(later, 'Moving', 'inshore', 3)).toBe('clear');

  const receding = relativeMotion(
    own,
    contact(1000, 1100),
    3,
    0,
    5,
    headingEast,
  );
  expect(receding.trackCrossing).toBeUndefined();
  expect(assessTraffic(receding, 'Moving', 'coastal', 3)).toBe('clear');
  expect(
    relativeMotion(own, contact(300, 1100), 3, 0, 5, Math.PI).trackCrossing,
  ).toBeUndefined();
});
