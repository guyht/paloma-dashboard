import type { Point } from './traffic';
import { cellAt, intensity, loadFrame, loadManifest, staleForecast } from './weather';

export interface WatchWindForecast {
  run?: string;
  expires?: number;
  readings: { time: number; wind: number }[];
}

export async function anchorWindForecast(
  anchor: Point,
  now: number,
  signal: AbortSignal,
): Promise<WatchWindForecast | undefined> {
  const manifest = await loadManifest(AbortSignal.any([signal, AbortSignal.timeout(5000)]));
  const wind = manifest.layers.wind;
  if (!wind || staleForecast(wind, manifest.maxAgeMinutes, now)) return;
  const cell = cellAt(wind, anchor);
  if (cell === null) return;
  const readings: WatchWindForecast['readings'] = [];
  let lastHour = -1;
  for (const [i, frame] of wind.frames.entries()) {
    const time = Date.parse(frame.valid);
    if (time < now) continue;
    if (time - now > 12 * 3600000 || signal.aborted) break;
    const hour = Math.floor((time - now) / 3600000);
    if (hour === lastHour) continue;
    lastHour = hour;
    const grid = await loadFrame(wind, i, AbortSignal.any([signal, AbortSignal.timeout(5000)])).catch(() => undefined);
    const speed = grid && intensity(grid, cell);
    if (typeof speed === 'number' && Number.isFinite(speed) && speed >= 0)
      readings.push({ time, wind: speed });
  }
  const ageLimit = wind.maxAgeMinutes ?? manifest.maxAgeMinutes;
  const issue = Date.parse(wind.run ?? '');
  const expires = Number.isFinite(issue) && ageLimit > 0 ? issue + ageLimit * 60000 : undefined;
  return readings.length ? { run: wind.run, expires, readings } : undefined;
}
