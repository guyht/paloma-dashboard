import type { Point } from './traffic';
import {
  currentAlongCourse,
  loadFrame,
  nearestFrame,
  sample,
  type Manifest,
} from './weather';

export interface PassageLeg {
  nm: number;
  bearing: number;
  eta: number;
  point: Point;
}

export async function passageWeather(
  legs: PassageLeg[],
  manifest: Manifest,
  signal: AbortSignal,
  previousSamples: Map<string, number>,
) {
  const nextSamples = new Map<string, number>();
  const frames = new Map<string, ReturnType<typeof loadFrame>>();
  async function forecast(
    field: 'wind' | 'gust' | 'wave' | 'current',
    leg: PassageLeg,
  ) {
    const layer = manifest.layers[field];
    if (
      !layer ||
      (field === 'current' && !leg.nm) ||
      leg.eta < Date.parse(layer.frames[0].valid) ||
      leg.eta > Date.parse(layer.frames.at(-1)!.valid)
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
      return { value: previous, cached: false };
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
      if (value !== null && !grid.cached) nextSamples.set(sampleKey, value);
      return value === null ? null : { value, cached: !!grid.cached };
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
