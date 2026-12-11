import { openDB, type DBSchema, type IDBPDatabase } from 'idb';

export interface TrafficLogEntry {
  key: string;
  name: string;
  startedAt: number;
  acknowledgedAt?: number;
  basis: 'approach' | 'range';
  range?: number;
  cpa?: number;
  seconds?: number;
}

export type TrafficLogEvent =
  | { kind: 'danger'; entry: TrafficLogEntry }
  | { kind: 'acknowledgement'; key: string; at: number };

const logLimit = 20;

interface TrafficLogDatabase extends DBSchema {
  logs: { key: 'recent'; value: TrafficLogEntry[] };
}

let database: Promise<IDBPDatabase<TrafficLogDatabase>> | undefined;

function openTrafficLog() {
  return (database ??= openDB<TrafficLogDatabase>('paloma-helm-ais', 1, {
    upgrade(db) {
      db.createObjectStore('logs');
    },
  }).catch((error) => {
    database = undefined;
    throw error;
  }));
}

export async function loadTrafficLog() {
  const db = await openTrafficLog();
  return (await db.get('logs', 'recent')) ?? [];
}

export async function saveTrafficLogEvents(events: TrafficLogEvent[]) {
  const db = await openTrafficLog();
  const transaction = db.transaction('logs', 'readwrite');
  const previous = (await transaction.store.get('recent')) ?? [];
  const entries = events.reduce(applyTrafficLogEvent, previous);
  if (entries !== previous) await transaction.store.put(entries, 'recent');
  await transaction.done;
  return entries;
}

export function applyTrafficLogEvent(
  entries: TrafficLogEntry[],
  event: TrafficLogEvent,
): TrafficLogEntry[] {
  if (event.kind === 'danger') {
    if (entries.some((entry) => entry.key === event.entry.key)) return entries;
    return [event.entry, ...entries].slice(0, logLimit);
  }
  const index = entries.findIndex(
    (entry) => entry.key === event.key && entry.acknowledgedAt === undefined,
  );
  if (index === -1) return entries;
  return entries.map((entry, i) =>
    i === index
      ? { ...entry, acknowledgedAt: Math.max(entry.startedAt, event.at) }
      : entry,
  );
}
