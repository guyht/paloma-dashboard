import { expect, test } from '@playwright/test';
import {
  assessTrafficContacts,
  TrafficAlertStability,
  type Target,
  type TrafficPreset,
} from '../src/traffic';

const metresPerDegree = (Math.PI * 6371008.8) / 180;

function makeStationaryContact(range: number, now: number): Target {
  return {
    id: 'one',
    name: 'Contact',
    position: [0, range / metresPerDegree],
    speed: 0,
    time: now,
  };
}

test('hold an alert until both the distance allowance and the continuous release time are met', () => {
  const stability = new TrafficAlertStability();
  function report(range: number, time: number) {
    const contacts = assessTrafficContacts(
      [makeStationaryContact(range, time)],
      time,
      [0, 0],
      0,
      undefined,
      'anchor',
    );
    return stability.update(contacts, time, 'boat', 'anchor', 0)[0];
  }

  expect(report(150, 1000).assessment).toBe('danger');
  expect(report(230, 2000).holdingAlert).toBe(true);
  expect(report(230, 34000).assessment).toBe('danger');
  expect(report(300, 35000).assessment).toBe('danger');
  expect(report(230, 57000).assessment).toBe('danger');
  expect(report(300, 58000).assessment).toBe('danger');
  expect(report(300, 87999).assessment).toBe('danger');
  expect(report(300, 88000).assessment).toBe('caution');
  expect(report(150, 89000).assessment).toBe('danger');
});

test('reset holds for missing motion, removed contacts and changed vessel or preset', () => {
  const stability = new TrafficAlertStability();
  function report(
    contact: Target,
    vessel = 'boat',
    preset: TrafficPreset = 'anchor',
  ) {
    const contacts = assessTrafficContacts(
      [contact],
      contact.time,
      [0, 0],
      0,
      undefined,
      preset,
    );
    return stability.update(contacts, contact.time, vessel, preset, 0)[0]
      .assessment;
  }
  expect(report(makeStationaryContact(150, 1000))).toBe('danger');
  expect(
    report({ ...makeStationaryContact(150, 2000), speed: undefined }),
  ).toBe('unknown');
  expect(report(makeStationaryContact(300, 3000))).toBe('caution');
  expect(report(makeStationaryContact(150, 4000))).toBe('danger');
  stability.update([], 5000, 'boat', 'anchor', 0);
  expect(report(makeStationaryContact(300, 6000))).toBe('caution');
  expect(report(makeStationaryContact(150, 7000))).toBe('danger');
  expect(report(makeStationaryContact(300, 8000), 'another boat')).toBe(
    'caution',
  );
  expect(report(makeStationaryContact(150, 9000), 'another boat')).toBe(
    'danger',
  );
  expect(
    report(makeStationaryContact(300, 10000), 'another boat', 'coastal'),
  ).toBe('caution');
});
