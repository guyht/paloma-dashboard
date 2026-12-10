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
  async function save(validated: unknown) {
    if (!cache || signal.aborted) return;
    try {
      await cache.put(key.href, Response.json(validated));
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
