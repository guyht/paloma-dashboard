import type { Point } from './traffic';
import {
  coversForecastTime,
  currentAlongCourse,
  loadFrame,
  nearestFrame,
  pointDirection,
  sample,
  type Manifest,
} from './weather';

export interface PassageLeg {
  nm: number;
  bearing: number;
  eta: number;
  point: Point;
}

export interface PassageReading {
  value: number;
  cached: boolean;
  windFrom?: number;
}

export async function passageWeather(
  legs: PassageLeg[],
  manifest: Manifest,
  signal: AbortSignal,
  previousSamples: Map<string, PassageReading>,
) {
  const nextSamples = new Map<string, PassageReading>();
  const frames = new Map<string, ReturnType<typeof loadFrame>>();
  async function forecast(
    field: 'wind' | 'gust' | 'wave' | 'current',
    leg: PassageLeg,
  ) {
    const layer = manifest.layers[field];
    if (
      !layer ||
      (field === 'current' && !leg.nm) ||
      !coversForecastTime(layer, leg.eta)
    )
      return null;
    const index = nearestFrame(layer, leg.eta);
    const frame = layer.frames[index];
    const key = field + '/' + index;
    const sampleKey = JSON.stringify([
      field,
      layer.run,
      frame.valid,
      frame.url,
      leg.point,
      field === 'current' ? leg.bearing : null,
    ]);
    const previous = previousSamples.get(sampleKey);
    if (previous !== undefined) {
      nextSamples.set(sampleKey, previous);
      return previous;
    }
    let pending = frames.get(key);
    if (!pending) {
      pending = loadFrame(layer, index, signal);
      frames.set(key, pending);
    }
    try {
      const grid = await pending;
      const value =
        field === 'current'
          ? currentAlongCourse(layer, grid, leg.point, leg.bearing)
          : sample(layer, grid, leg.point);
      if (value === null) return null;
      const reading: PassageReading = { value, cached: !!grid.cached };
      if (field === 'wind')
        reading.windFrom = pointDirection(layer, grid, leg.point, field) ?? undefined;
      if (!grid.cached) nextSamples.set(sampleKey, reading);
      return reading;
    } catch {
      return null;
    }
  }
  const result = await Promise.all(
    legs.map(async (leg) => {
      const [wind, gust, wave, current] = await Promise.all([
        forecast('wind', leg),
        forecast('gust', leg),
        forecast('wave', leg),
        forecast('current', leg),
      ]);
      return { wind, gust, wave, current };
    }),
  );
  if (!signal.aborted) {
    previousSamples.clear();
    for (const [key, value] of nextSamples) previousSamples.set(key, value);
  }
  return result;
}
