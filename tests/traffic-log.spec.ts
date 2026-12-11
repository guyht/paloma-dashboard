import { expect, test } from '@playwright/test';
import { applyTrafficLogEvent, type TrafficLogEntry } from '../src/traffic-log';
import { TrafficIncidents } from '../src/traffic-incidents';
import type { TrafficContact } from '../src/traffic';

const entry = (i: number): TrafficLogEntry => ({
  key: `incident-${i}`,
  name: 'Harbour ferry',
  startedAt: i,
  basis: 'approach',
  cpa: 300,
  seconds: 500,
});

test('retain the newest 20 alerts and record the first acknowledgement once', () => {
  let recent: TrafficLogEntry[] = [];
  for (let i = 0; i < 24; i++)
    recent = applyTrafficLogEvent(recent, { kind: 'danger', entry: entry(i) });
  expect(recent).toHaveLength(20);
  expect(recent[0].startedAt).toBe(23);
  expect(recent.at(-1)?.startedAt).toBe(4);
  const updated = applyTrafficLogEvent(recent, {
    kind: 'acknowledgement',
    key: 'incident-23',
    at: 30,
  });
  expect(updated[0].acknowledgedAt).toBe(30);
  expect(
    applyTrafficLogEvent(updated, {
      kind: 'acknowledgement',
      key: 'incident-23',
      at: 80,
    }),
  ).toBe(updated);
  expect(
    applyTrafficLogEvent(updated, {
      kind: 'acknowledgement',
      key: 'incident-1',
      at: 80,
    }),
  ).toBe(updated);
  expect(
    applyTrafficLogEvent(updated, { kind: 'danger', entry: entry(23) }),
  ).toBe(updated);
});

test('log the first assessment in each incident and link its later acknowledgement', () => {
  const contact: TrafficContact = {
    target: {
      id: 'contact',
      name: 'Harbour ferry',
      position: [0, 0.1],
      time: 1000,
    },
    assessment: 'danger',
    motion: 'Moving',
    metrics: { range: 900, cpa: 300, seconds: 500 },
  };
  let records: TrafficLogEntry[] = [];
  const tracker = new TrafficIncidents(
    (event) => (records = applyTrafficLogEvent(records, event)),
  );
  tracker.update([contact], 'self', 'approach', 1000);
  tracker.update(
    [{ ...contact, metrics: { range: 800, cpa: 200, seconds: 100 } }],
    'self',
    'approach',
    2000,
  );
  expect(records).toHaveLength(1);
  expect(records[0]).toMatchObject({ cpa: 300, seconds: 500, startedAt: 1000 });
  tracker.update(
    [{ ...contact, assessment: 'clear' }],
    'self',
    'approach',
    3000,
  );
  tracker.acknowledge('contact', 4000);
  expect(records[0].acknowledgedAt).toBe(4000);
  tracker.update([contact], 'self', 'range', 5000);
  expect(records).toHaveLength(2);
  expect(records[0]).toMatchObject({
    basis: 'range',
    range: 900,
    startedAt: 5000,
  });
  expect(records[0].key).not.toBe(records[1].key);
});
