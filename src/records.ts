import { openDB, type DBSchema } from 'idb';
import { coordinates, positionPath, type Samples } from './telemetry';
import type { Point } from './traffic';
import { leg } from './routes.svelte';
export interface RecordPoint {
  vessel: string;
  time: number;
  position: Point;
  readings: Record<string, number>;
}
interface Log extends DBSchema {
  points: {
    key: [string, number];
    value: RecordPoint;
    indexes: { time: number };
  };
}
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
  if (!position || Date.now() - fix.time >= 10000) return;
  const time = Math.floor(fix.time / 10000) * 10000;
  const readings: Record<string, number> = {};
  for (const [path, node] of Object.entries(samples))
    if (
      Math.abs(fix.time - node.time) < 10000 &&
      typeof node.value === 'number' &&
      Number.isFinite(node.value)
    )
      readings[path] = node.value;
  const db = await getStore(),
    tx = db.transaction('points', 'readwrite');
  await tx.store.put({ vessel, time, position, readings });
  let old = await tx.store
    .index('time')
    .openCursor(IDBKeyRange.upperBound(Date.now() - retention));
  while (old) {
    await old.delete();
    old = await old.continue();
  }
  await tx.done;
}
export async function readTracks(vessel: string) {
  const db = await getStore(),
    rows = await db.getAll(
      'points',
      IDBKeyRange.bound([vessel, Date.now() - retention], [vessel, Date.now()]),
    );
  const result: RecordPoint[][] = [];
  for (const row of rows) {
    let trip = result.at(-1);
    if (!trip || row.time - trip.at(-1)!.time > 300000) {
      trip = [];
      result.push(trip);
    }
    trip.push(row);
  }
  return result.reverse();
}
export function distanceRun(rows: RecordPoint[]) {
  return rows
    .slice(1)
    .reduce((sum, r, i) => sum + leg(rows[i].position, r.position).nm, 0);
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
  const blob = new Blob(
    [
      '<?xml version="1.0"?><gpx version="1.1" creator="Paloma Helm" xmlns="http://www.topografix.com/GPX/1/1"><trk><trkseg>',
      ...points,
      '</trkseg></trk></gpx>',
    ],
    { type: 'application/gpx+xml' },
  );
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download =
    'paloma-' + new Date(rows[0].time).toISOString().slice(0, 10) + '.gpx';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
