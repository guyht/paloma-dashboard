import type { Field, Layer, Manifest } from './weather';

export const boatPublisher = 'Open-Meteo ECMWF/GFS + marine';
const minute = 60000;
const cycle = 360 * minute;

// refresh.py stages and renames an entire run into this directory once.
// The selector republishes the index every ten minutes, even for unchanged
// data. Only this publisher's verified run paths can ignore that timestamp.
export function boatCycle(source: string, field: Field, layer: Layer, manifest: URL) {
  if (source !== boatPublisher || !layer.run || !layer.frames.length) return;
  const run = Date.parse(layer.run);
  if (!Number.isFinite(run) || run % cycle !== 0) return;
  const folder = new Date(run).toISOString().slice(0, 13).replaceAll('-', '') + 'Z';
  const prefix = new URL('forecast/' + folder + '/' + field + '/', manifest).href;
  if (layer.frames.every(f => f.url.startsWith(prefix) && /^[\w-]+\.json$/.test(f.url.slice(prefix.length))))
    return run;
}

export function nextForecast(feed: Manifest) {
  const run = feed.layers.wind?.origin?.cycle;
  // On-board timer starts at :20 UTC with up to five minutes of jitter.
  // Allow for publication and validation. This is an ETA, not a guarantee.
  if (run !== undefined) return run + cycle + 30 * minute;
}

export function forecastTip(eta: number | undefined, now: number) {
  if (eta === undefined) return '';
  const minutes = Math.ceil((eta - now) / minute);
  if (minutes <= 0) return minutes > -10 ? 'Forecast due' : 'Forecast delayed';
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  return 'Next forecast ~' + (hours ? hours + 'h' : '') +
    (remainder ? (hours ? ' ' : '') + remainder + 'm' : '');
}
