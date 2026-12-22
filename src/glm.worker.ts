import h5 from 'h5wasm';
import { decodeFlashes, glmFile, interval, listedFiles, type FlashQuery, type FlashResult } from './glm';

const origin = 'https://noaa-goes19.s3.amazonaws.com/';
const send = (response: FlashResult) => self.postMessage(response);

async function download(path: string, signal: AbortSignal) {
  const r = await fetch(origin + path, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(9000)]),
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    redirect: 'error',
    cache: path.startsWith('?') ? 'no-store' : 'default',
  });
  if (!r.ok || Number(r.headers.get('content-length')) > 8_000_000) throw Error('GLM unavailable');
  return r;
}

async function decode(bytes: ArrayBuffer, start: number) {
  const { FS } = await h5.ready;
  if (bytes.byteLength > 8_000_000) throw Error('Unexpected GLM size');
  const path = '/scan.nc';
  FS.writeFile(path, new Uint8Array(bytes));
  try {
    const file = new h5.File(path, 'r');
    try {
      function column(name: string) {
        const data = file.get(name);
        if (!(data instanceof h5.Dataset) || data.shape?.length !== 1 || data.shape[0] > 50000)
          throw Error('Invalid GLM dataset');
        return data;
      }
      const times = column('flash_time_offset_of_first_event');
      const units = String(times.attrs.units.value);
      if (
        Date.parse(String(file.attrs.time_coverage_start.value)) !== start ||
        Date.parse(String(file.attrs.time_coverage_end.value)) !== start + interval ||
        !units.startsWith('seconds since ') ||
        Date.parse(units.slice(14).replace(' ', 'T') + 'Z') !== start ||
        times.attrs._Unsigned.value !== 'true'
      )
        throw Error('Unexpected GLM time');
      const lon = column('flash_lon').value,
        lat = column('flash_lat').value;
      const flags = column('flash_quality_flag').value,
        time = times.value;
      if (!(
        lon instanceof Float32Array &&
        lat instanceof Float32Array &&
        flags instanceof Int16Array &&
        (time instanceof Int16Array || time instanceof Uint16Array)
      ))
        throw Error('Invalid GLM data');
      return decodeFlashes(
        start,
        lon,
        lat,
        time,
        flags,
        Number(times.attrs.scale_factor.value),
        Number(times.attrs.add_offset.value),
      );
    } finally {
      file.close();
    }
  } finally {
    FS.unlink(path);
  }
}

async function fetchHour(starts: number[], id: number, signal: AbortSignal) {
  const { folder, prefix } = glmFile(Math.min(...starts));
  const listing = await download(
    '?list-type=2&prefix=' + folder + '&start-after=' + prefix + '&max-keys=16',
    signal,
  );
  const files = listedFiles(await listing.text(), starts);
  const queue = starts.filter((t) => files.has(t));
  async function next() {
    while (!signal.aborted && queue.length) {
      const start = queue.shift()!;
      try {
        const bytes = await (await download(files.get(start)!, signal)).arrayBuffer();
        signal.throwIfAborted();
        const points = await decode(bytes, start);
        if (!signal.aborted) send({ id, start, points });
      } catch {
        /* Leave an explicit gap. Other scans can still be displayed. */
      }
    }
  }
  await Promise.all([next(), next()]);
}

let request: AbortController | undefined;
self.onmessage = async ({ data: { starts, id } }: MessageEvent<FlashQuery>) => {
  request?.abort();
  if (!starts.length) return;
  request = new AbortController();
  const { signal } = request;
  const groups = new Map<string, number[]>();
  for (const t of starts) {
    const { folder } = glmFile(t);
    if (!groups.has(folder)) groups.set(folder, []);
    groups.get(folder)!.push(t);
  }
  await Promise.allSettled([...groups.values()].map((group) => fetchHour(group, id, signal)));
  if (!signal.aborted) send({ id, done: true });
};
