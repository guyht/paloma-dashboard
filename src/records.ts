import { downloadGpx } from './gpx';
import { openDB, type DBSchema } from 'idb';
import { coordinates, positionPath, type Samples } from './telemetry';
import type { Point } from './traffic';
import { leg } from './routes.svelte';
export interface RecordPoint {
  vessel: string;
  time: number;
  position: Point;
  readings: Record<string, number>;
  trackName?: string;
}
interface Log extends DBSchema {
  points: {
    key: [string, number];
    value: RecordPoint;
    indexes: { time: number };
  };
}
export const recordingInterval = 10000;
const tripGap = 5 * 60000;
const retention = 7 * 86400000;
const database = () =>
  openDB<Log>('paloma-helm-recordings', 1, {
    upgrade(db) {
      db.createObjectStore('points', {
        keyPath: ['vessel', 'time'],
      }).createIndex('time', 'time');
    },
  });
let store: ReturnType<typeof database> | undefined;
const getStore = () => (store ??= database());
export async function writeRecord(vessel: string, samples: Samples) {
  const fix = samples[positionPath],
    position = coordinates(fix?.value);
  if (!position || Date.now() - fix.time >= recordingInterval) return;
  const time = Math.floor(fix.time / recordingInterval) * recordingInterval;
  const readings: Record<string, number> = {};
  for (const [path, node] of Object.entries(samples))
    if (
      Math.abs(fix.time - node.time) < recordingInterval &&
      typeof node.value === 'number' &&
      Number.isFinite(node.value)
    )
      readings[path] = node.value;
  const db = await getStore(),
    tx = db.transaction('points', 'readwrite');
  const range = IDBKeyRange.bound([vessel, time - tripGap], [vessel, time]);
  const previous = await tx.store.openCursor(range, 'prev');
  const point: RecordPoint = { vessel, time, position, readings };
  // Keep the name on the newest fix so it follows an ongoing trip across retention.
  if (previous?.value.trackName) {
    const preceding = previous.value;
    point.trackName = preceding.trackName;
    if (preceding.time !== time) {
      delete preceding.trackName;
      await previous.update(preceding);
    }
  }
  await tx.store.put(point);
  let old = await tx.store
    .index('time')
    .openCursor(IDBKeyRange.upperBound(Date.now() - retention));
  while (old) {
    await old.delete();
    old = await old.continue();
  }
  await tx.done;
}
export async function readRecordingWindow(
  vessel: string,
  start: number,
  end: number,
) {
  const db = await getStore();
  return db.getAll('points', IDBKeyRange.bound([vessel, start], [vessel, end]));
}
export async function readTracks(vessel: string) {
  const end = Date.now();
  const rows = await readRecordingWindow(vessel, end - retention, end);
  const result: RecordPoint[][] = [];
  for (const row of rows) {
    let trip = result.at(-1);
    if (!trip || row.time - trip.at(-1)!.time > tripGap) {
      trip = [];
      result.push(trip);
    }
    trip.push(row);
  }
  return result.reverse();
}
export async function updateTrip(rows: RecordPoint[], name: string | null) {
  if (!rows.length || (name !== null && !name.trim()))
    throw Error('Enter a track name');
  const first = rows[0],
    last = rows[rows.length - 1];
  const db = await getStore(),
    tx = db.transaction('points', 'readwrite');
  const range = IDBKeyRange.bound(
    [first.vessel, first.time],
    [first.vessel, last.time],
  );
  if ((await tx.store.count(range)) !== rows.length)
    throw Error('Track changed. Reopen it to continue.');
  let end = await tx.store.get([last.vessel, last.time]);
  if (!end) throw Error('Track unavailable');
  // A recording may have continued while the name or confirmation was open.
  let next = await tx.store.openCursor(
    IDBKeyRange.bound([last.vessel, last.time], [last.vessel, Infinity], true),
  );
  while (next && next.value.time - end.time <= tripGap) {
    end = next.value;
    next = await next.continue();
  }
  if (end.trackName !== last.trackName)
    throw Error('Track name changed. Reopen it to continue.');
  if (name === null) await tx.store.delete(range);
  else await tx.store.put({ ...end, trackName: name.trim() });
  await tx.done;
}

export function distanceRun(rows: RecordPoint[]) {
  return rows
    .slice(1)
    .reduce((sum, r, i) => sum + leg(rows[i].position, r.position).nm, 0);
}
export function trackSummary(rows: RecordPoint[]) {
  const start = rows[0]?.time;
  const end = rows.at(-1)?.time;
  let total = 0,
    peak = 0,
    speedCount = 0;
  for (const { readings } of rows) {
    const speed = readings['navigation.speedOverGround'];
    if (!Number.isFinite(speed) || speed < 0) continue;
    total += speed;
    peak = Math.max(peak, speed);
    speedCount++;
  }
  return {
    start,
    end,
    seconds:
      start === undefined || end === undefined
        ? 0
        : Math.round((end - start) / 1000),
    distance: distanceRun(rows),
    average: speedCount ? total / speedCount : undefined,
    maximum: speedCount ? peak : undefined,
  };
}

export function downloadTrip(rows: RecordPoint[]) {
  const points = rows.map(
    (r) =>
      '<trkpt lat="' +
      r.position[1] +
      '" lon="' +
      r.position[0] +
      '"><time>' +
      new Date(r.time).toISOString() +
      '</time></trkpt>',
  );
  const title = rows.at(-1)?.trackName;
  const trackName = title
    ? '<name>' +
      title
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;') +
      '</name>'
    : '';
  const blob = new Blob(
    [
      '<?xml version="1.0"?><gpx version="1.1" creator="Paloma Helm" xmlns="http://www.topografix.com/GPX/1/1"><trk>',
      trackName,
      '<trkseg>',
      ...points,
      '</trkseg></trk></gpx>',
    ],
    { type: 'application/gpx+xml' },
  );
  downloadGpx(
    blob,
    'paloma-' + new Date(rows[0].time).toISOString().slice(0, 10) + '.gpx',
  );
}
