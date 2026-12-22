import { decodeBoatGrid } from './boat-current';
import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import { resourceId } from './resource-id';
import { loadFrame, type Field, type Grid, type Layer, type Manifest } from './weather';

export interface ForecastPack {
  id: string;
  field: Field;
  source: string;
  layer: Layer;
  maxAgeMinutes: number;
  bytes: number;
}

interface ForecastPackDatabase extends DBSchema {
  catalogue: { key: 'saved'; value: ForecastPack };
  frames: { key: string; value: Blob };
}

const storageLimit = 50 * 1024 * 1024;
let pendingDatabase: Promise<IDBPDatabase<ForecastPackDatabase>> | undefined;
function database() {
  pendingDatabase ??= openDB<ForecastPackDatabase>('paloma-forecast-packs', 1, {
    upgrade(db) {
      db.createObjectStore('catalogue');
      db.createObjectStore('frames');
    },
  }).catch(error => {
    pendingDatabase = undefined;
    throw error;
  });
  return pendingDatabase;
}

function frameId(pack: ForecastPack, index: number) {
  return pack.id + ':' + index;
}

export async function readForecastPack() {
  return (await database()).get('catalogue', 'saved');
}

export async function readForecastPackFrame(pack: ForecastPack, index: number): Promise<Grid> {
  const stored = await (await database()).get('frames', frameId(pack, index));
  if (!stored) throw Error('Saved frame unavailable');
  return decodeBoatGrid(pack, { ...JSON.parse(await stored.text()), cached: true });
}

export async function removeForecastPack(id: string) {
  const tx = (await database()).transaction(['catalogue', 'frames'], 'readwrite');
  const catalogue = tx.objectStore('catalogue');
  if ((await catalogue.get('saved'))?.id !== id) throw Error('Saved pack changed');
  await Promise.all([catalogue.delete('saved'), tx.objectStore('frames').clear(), tx.done]);
}

export async function saveForecastPack(
  manifest: Manifest,
  field: Field,
  now: number,
  progress: (saved: number, total: number) => void,
  signal: AbortSignal,
): Promise<ForecastPack> {
  const layer = manifest.layers[field];
  if (field === 'radar' || !layer) throw Error('Choose a field with forecast frames');
  const indexes = layer.frames.flatMap(({ valid }, index) => {
    const offset = Date.parse(valid) - now;
    return offset >= -90 * 60000 && offset <= 48 * 3600000 ? [index] : [];
  });
  if (!indexes.length) throw Error('No forecast frames in the next 48 hours');
  const db = await database();
  const bodies: Blob[] = [];
  let bytes = 0;
  progress(0, indexes.length);
  for (const index of indexes) {
    signal.throwIfAborted();
    const { values, north, currentEncoding } = await loadFrame(layer, index, AbortSignal.any([signal, AbortSignal.timeout(8000)]));
    const body = new Blob([JSON.stringify({ values, north, currentEncoding })], { type: 'application/json' });
    bytes += body.size;
    if (bytes > storageLimit) throw Error('Forecast exceeds the 50 MB pack limit');
    bodies.push(body);
    progress(bodies.length, indexes.length);
  }
  signal.throwIfAborted();
  const pack = {
    id: resourceId(), field, source: manifest.source, maxAgeMinutes: manifest.maxAgeMinutes,
    layer: { ...layer, frames: indexes.map(index => {const {valid,url}=layer.frames[index];return {valid,url}}) }, bytes,
  };
  const tx = db.transaction(['catalogue', 'frames'], 'readwrite');
  const frames = tx.objectStore('frames');
  const cancel = () => {
    try { tx.abort(); } catch { /* The transaction already finished. */ }
  };
  signal.addEventListener('abort', cancel, { once: true });
  try {
    await Promise.all([
      frames.clear(),
      ...bodies.map((body, index) => frames.put(body, frameId(pack, index))),
      tx.objectStore('catalogue').put(pack, 'saved'),
      tx.done,
    ]);
  } finally {
    signal.removeEventListener('abort', cancel);
  }
  return pack;
}
