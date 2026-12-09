import { z } from 'zod';

/**
 * The weather manifest contract for the rewrite.
 *
 * Frames are plain JSON grids rather than rendered tiles, because the helm has
 * to recolour and re-contour them at every mode change — a baked PNG cannot be
 * re-ramped, and the old feed's per-layer PNGs were why the field could not
 * follow a theme or a unit change.
 */

export const FrameSchema = z.object({
  /** Frame time, ISO 8601 UTC. */
  time: z.string(),
  /** Grid path relative to the manifest. */
  url: z.string()
});

export const LayerSchema = z.object({
  id: z.string(),
  name: z.string(),
  unit: z.string(),
  /** Layer is an overlay of this kind; drives the ramp and the contouring. */
  kind: z.enum(['wind', 'swell', 'wave', 'rain', 'pressure']),
  frames: z.array(FrameSchema).min(1)
});

export const ManifestSchema = z.object({
  generatedAt: z.string(),
  /** [west, south, east, north] covered by every grid in this manifest. */
  bounds: z.tuple([z.number(), z.number(), z.number(), z.number()]),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  layers: z.array(LayerSchema)
});

export const GridSchema = z.object({
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  /** Row-major values; null means no reading. */
  values: z.array(z.number().nullable()),
  /**
   * Row-major wind direction in degrees *from*, aligned with `values`. Present
   * on wind grids only: speed alone gives a particle nothing to travel along.
   */
  directions: z.array(z.number().nullable()).optional()
});

export type Manifest = z.infer<typeof ManifestSchema>;
export type Layer = z.infer<typeof LayerSchema>;
export type Frame = z.infer<typeof FrameSchema>;
export type Grid = z.infer<typeof GridSchema>;

/** Fetch and validate the manifest; a malformed feed fails loudly, not silently. */
export async function loadManifest(base = ''): Promise<Manifest> {
  // Relative, not absolute: the app is mounted under a path (/paloma-dashboard/),
  // so a leading slash would look for the feed at the server root.
  const res = await fetch(`${base}/weather/manifest.json`.replace(/^\//, ''), { cache: 'no-store' });
  if (!res.ok) throw new Error(`weather manifest ${res.status}`);
  return ManifestSchema.parse(await res.json());
}

export async function loadGrid(base: string, frame: Frame): Promise<Grid> {
  const res = await fetch(`${base}/${frame.url}`.replace(/^\//, ''), { cache: 'force-cache' });
  if (!res.ok) throw new Error(`weather frame ${res.status}`);
  return GridSchema.parse(await res.json());
}

/** The layer a mode starts on: sail watches wind, anchor watches swell. */
export function defaultLayerFor(mode: 'plan' | 'sail' | 'anchor'): Layer['kind'] {
  if (mode === 'anchor') return 'swell';
  if (mode === 'plan') return 'rain';
  return 'wind';
}

/** Nearest frame to a time, so the axis and the field can never disagree. */
export function frameAt(layer: Layer, time: number): Frame {
  let best = layer.frames[0];
  let bestDelta = Infinity;
  for (const frame of layer.frames) {
    const delta = Math.abs(Date.parse(frame.time) - time);
    if (delta < bestDelta) {
      bestDelta = delta;
      best = frame;
    }
  }
  return best;
}
