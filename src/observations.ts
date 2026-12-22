export interface ObservationFrame {
  valid: number;
  url: string;
}
export interface ObservationLayer {
  frames: ObservationFrame[];
  bounds: [number, number, number, number];
}

export function weatherFrameUrl(value: unknown, base: URL): URL | undefined {
  if (typeof value !== 'string' || !value.trim()) return;
  try {
    const url = new URL(value, base);
    if (
      !url.username &&
      !url.password &&
      (url.protocol === 'https:' ||
        (url.protocol === 'http:' && url.origin === base.origin))
    )
      return url;
  } catch {
    // Ignore this frame and keep the rest of the feed available.
  }
}

export function observationLayer(
  raw: unknown,
  base: URL,
  tiled = false,
): ObservationLayer | undefined {
  if (
    !raw ||
    typeof raw !== 'object' ||
    !('frames' in raw) ||
    !('bounds' in raw)
  )
    return;
  const { frames, bounds } = raw;
  if (
    !Array.isArray(bounds) ||
    bounds.length !== 4 ||
    !bounds.every(Number.isFinite) ||
    bounds[0] < -180 ||
    bounds[0] >= 180 ||
    bounds[2] > bounds[0] + 360 ||
    bounds[1] < -90 ||
    bounds[3] > 90 ||
    bounds[0] >= bounds[2] ||
    bounds[1] >= bounds[3] ||
    !Array.isArray(frames)
  )
    return;
  const usable: ObservationFrame[] = [];
  for (const frame of frames) {
    if (typeof frame?.valid !== 'string' || typeof frame.url !== 'string')
      continue;
    if (tiled && !['{z}', '{x}', '{y}'].every((tag) => frame.url.includes(tag)))
      continue;
    const valid = Date.parse(frame.valid);
    const url = weatherFrameUrl(frame.url, base);
    if (Number.isFinite(valid) && url) {
      const href = tiled
        ? url.href.replace(/%7B([xyz])%7D/gi, '{$1}')
        : url.href;
      usable.push({ valid, url: href });
    }
  }
  if (usable.length)
    return {
      frames: usable.sort((a, b) => b.valid - a.valid),
      bounds: [bounds[0], bounds[1], bounds[2], bounds[3]],
    };
}

export function recentFrame(
  layer: ObservationLayer | undefined,
  time: number,
  maxAge: number,
) {
  return layer?.frames.find((f) => f.valid <= time && time - f.valid < maxAge);
}
