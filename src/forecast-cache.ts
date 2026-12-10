import type { Field, Grid, Layer } from './weather';

interface FrameInfo {
  manifest: string;
  source: string;
  field: Field;
  run?: string;
  valid: string;
  from: number;
  until: number;
  geometry: Pick<Layer, 'bounds' | 'width' | 'height'>;
}
const infoHeader = 'x-paloma-frame-info';

// Key frames by valid time and model run since providers can reuse frame URLs.
const storeName = 'paloma-forecast-v1';
const frameLimit = 32;

export async function forecastResponse(
  url: string,
  signal: AbortSignal,
  frameKey?: string,
) {
  const cache = await globalThis.caches?.open(storeName).catch(() => undefined);
  const key = new URL(url);
  if (frameKey) key.searchParams.set('_paloma_frame', frameKey);

  let response: Response | undefined;
  try {
    response = await fetch(url, { signal, cache: 'no-store' });
  } catch (error) {
    if (signal.aborted || !cache) throw error;
  }
  if (!response || response.status >= 500) {
    const previous = await cache?.match(key.href);
    if (previous) return { response: previous, cached: true };
  }
  if (!response?.ok) throw Error('Forecast request failed');

  return { response, cached: false, save };

  // Storage availability and quota must never prevent rendering a live frame.
  async function save(validated: unknown, info?: FrameInfo) {
    if (!cache || signal.aborted) return;
    try {
      const headers = info
        ? { [infoHeader]: encodeURIComponent(JSON.stringify(info)) }
        : undefined;
      await cache.put(key.href, Response.json(validated, { headers }));
      if (frameKey) {
        const frames = (await cache.keys()).filter((request) =>
          new URL(request.url).searchParams.has('_paloma_frame'),
        );
        for (const old of frames.slice(
          0,
          Math.max(0, frames.length - frameLimit),
        )) {
          await cache.delete(old);
        }
      }
    } catch {
      /* Live response remains readable. */
    }
  }
}

export async function archivedFrame(
  manifest: string,
  field: Field,
  time: number,
  signal: AbortSignal,
) {
  const cache = await globalThis.caches?.open(storeName);
  if (!cache) return;
  let match: { info: FrameInfo; response: Response } | undefined;
  for (const key of await cache.keys()) {
    signal.throwIfAborted();
    if (!new URL(key.url).searchParams.has('_paloma_frame')) continue;
    const response = await cache.match(key);
    const header = response?.headers.get(infoHeader);
    if (!response || !header) continue;
    const info: FrameInfo = JSON.parse(decodeURIComponent(header));
    if (
      info.manifest !== manifest ||
      info.field !== field ||
      (info.run && Date.parse(info.run) > time) ||
      time < info.from ||
      (field !== 'radar' && time >= info.until)
    )
      continue;
    if (!match || Date.parse(info.run ?? info.valid) > Date.parse(match.info.run ?? match.info.valid)) {
      match = { info, response };
    }
  }
  if (match && time < match.info.until)
    return { info: match.info, grid: (await match.response.json()) as Grid };
}
