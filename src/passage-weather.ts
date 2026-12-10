import type { Point } from './traffic';
import { loadFrame, nearestFrame, sample, type Manifest } from './weather';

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
) {
  const frames = new Map<string, ReturnType<typeof loadFrame>>();
  async function forecast(field: 'wind' | 'gust' | 'wave', leg: PassageLeg) {
    const layer = manifest.layers[field];
    if (
      !layer ||
      leg.eta < Date.parse(layer.frames[0].valid) ||
      leg.eta > Date.parse(layer.frames.at(-1)!.valid)
    )
      return null;
    const index = nearestFrame(layer, leg.eta);
    const key = field + '/' + index;
    let pending = frames.get(key);
    if (!pending) {
      pending = loadFrame(layer, index, signal);
      frames.set(key, pending);
    }
    try {
      const grid = await pending;
      const value = sample(layer, grid, leg.point);
      return value === null ? null : { value, cached: !!grid.cached };
    } catch {
      return null;
    }
  }
  return Promise.all(
    legs.map(async (leg) => {
      const [wind, gust, wave] = await Promise.all([
        forecast('wind', leg),
        forecast('gust', leg),
        forecast('wave', leg),
      ]);
      return { wind, gust, wave };
    }),
  );
}
