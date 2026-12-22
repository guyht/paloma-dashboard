import { expect, test } from '@playwright/test';
import { WatchedTrafficLoss } from '../src/watched-traffic-loss';
import type { Target } from '../src/traffic';

const watched = {
  id: 'vessels.urn:mrn:imo:mmsi:123456789',
  name: 'Watch vessel',
};
const fix: Target = { ...watched, position: [0, 0], time: 1000 };

test('alert only after a watched report ages out and dismiss it until recovery', () => {
  const tracker = new WatchedTrafficLoss();
  expect(tracker.update([watched], [], 'boat', 500)).toEqual([]);
  expect(tracker.update([watched], [fix], 'boat', 360_999)).toEqual([]);
  expect(tracker.update([watched], [fix], 'boat', 361_000)).toMatchObject([
    watched,
  ]);
  expect(tracker.update([watched], [], 'boat', 721_000)).toMatchObject([
    watched,
  ]);
  expect(tracker.dismiss(watched.id, 721_000)).toEqual([]);
  expect(tracker.update([watched], [fix], 'boat', 722_000)).toEqual([]);
  const recovery = { ...fix, time: 730_000 };
  expect(tracker.update([watched], [recovery], 'boat', 730_000)).toEqual([]);
  expect(tracker.update([watched], [], 'boat', 1_090_000)).toMatchObject([
    watched,
  ]);
  expect(tracker.update([], [], 'boat', 1_091_000)).toEqual([]);
});

test('forget previous fleet reports when reconnecting to another vessel', () => {
  const tracker = new WatchedTrafficLoss();
  expect(tracker.update([watched], [fix], 'boat', 361_000)).toMatchObject([
    watched,
  ]);
  expect(tracker.update([watched], [], 'another boat', 361_000)).toEqual([]);
});
