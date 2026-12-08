/**
 * Weather field texture packing.
 *
 * Deliberately renderer-agnostic: whether the field ends up as a deck.gl
 * BitmapLayer or as the baked texture the current helm uses, the work is the
 * same — turn a gridded value into RGBA, with no colour where there is no data,
 * so land never picks up a tint.
 */

export interface FieldGrid {
  width: number;
  height: number;
  /** Row-major values in the layer's own units. NaN means "no reading". */
  values: number[];
}

export interface ColourStop {
  at: number;
  /** 0-255 each. */
  rgb: [number, number, number];
}

export type Ramp = (value: number) => [number, number, number, number];

/** Build an RGBA ramp from ordered colour stops, linear between them. */
export function makeRamp(stops: ColourStop[], minAlpha = 0, maxAlpha = 235): Ramp {
  if (!stops.length) throw new Error('A ramp needs at least one colour stop');
  const sorted = [...stops].sort((a, b) => a.at - b.at);
  const lo = sorted[0].at;
  const hi = sorted[sorted.length - 1].at;

  return (value: number) => {
    if (!Number.isFinite(value)) return [0, 0, 0, 0];
    const t = hi === lo ? 0 : Math.min(1, Math.max(0, (value - lo) / (hi - lo)));

    let a = sorted[0];
    let b = sorted[sorted.length - 1];
    for (let i = 0; i < sorted.length - 1; i++) {
      if (value >= sorted[i].at && value <= sorted[i + 1].at) {
        a = sorted[i];
        b = sorted[i + 1];
        break;
      }
    }
    const span = b.at - a.at;
    const f = span === 0 ? 0 : Math.min(1, Math.max(0, (value - a.at) / span));
    const mix = (x: number, y: number) => Math.round(x + (y - x) * f);
    // Alpha rises with intensity, so a faint wind still reads as "some weather"
    // while the calm end stays nearly transparent over the chart.
    const alpha = Math.round(minAlpha + (maxAlpha - minAlpha) * t);
    return [mix(a.rgb[0], b.rgb[0]), mix(a.rgb[1], b.rgb[1]), mix(a.rgb[2], b.rgb[2]), alpha];
  };
}

/** Pack a grid into RGBA bytes; NaN and out-of-range cells stay fully clear. */
export function packTexture(grid: FieldGrid, ramp: Ramp): Uint8Array {
  const out = new Uint8Array(grid.width * grid.height * 4);
  for (let i = 0; i < grid.values.length && i < grid.width * grid.height; i++) {
    const [r, g, b, a] = ramp(grid.values[i]);
    const o = i * 4;
    out[o] = r;
    out[o + 1] = g;
    out[o + 2] = b;
    out[o + 3] = a;
  }
  return out;
}

/** Wind speed ramp: calm is invisible, strong is deep red. */
export const WIND_STOPS: ColourStop[] = [
  { at: 0, rgb: [64, 120, 200] },
  { at: 8, rgb: [70, 190, 190] },
  { at: 16, rgb: [120, 200, 90] },
  { at: 24, rgb: [235, 190, 60] },
  { at: 34, rgb: [225, 110, 50] },
  { at: 44, rgb: [190, 45, 45] }
];

/** Swell ramp for anchor mode: low swell is fine, high swell is not. */
export const SWELL_STOPS: ColourStop[] = [
  { at: 0, rgb: [70, 160, 210] },
  { at: 0.6, rgb: [90, 190, 170] },
  { at: 1.2, rgb: [230, 190, 70] },
  { at: 2, rgb: [220, 100, 50] },
  { at: 3, rgb: [180, 40, 40] }
];
