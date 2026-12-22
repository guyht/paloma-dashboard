// GOES-East GLM Level 2 Lightning Cluster-Filter Algorithm (LCFA).
export const interval = 20_000;
export const windowMs = 180_000;
export const historyMinutes = 120;
export type Flash = [longitude: number, latitude: number, time: number];
export type FlashQuery = { id: number; starts: number[] };
export type FlashResult = { id: number; start: number; points: Flash[] } | { id: number; done: true };

export function liveEnd(now: number) {
  // Allow time for publication. A missing file is still an explicit gap.
  return Math.floor((now - 15_000) / interval) * interval;
}

export function glmFile(start: number) {
  const time = new Date(start);
  const year = time.getUTCFullYear();
  const day = String(1 + Math.floor((start - Date.UTC(year, 0, 1)) / 86400000)).padStart(3, '0');
  const clock = time.toISOString().slice(11, 19).replaceAll(':', '');
  const folder = 'GLM-L2-LCFA/' + year + '/' + day + '/' + clock.slice(0, 2) + '/';
  return { folder, prefix: folder + 'OR_GLM-L2-LCFA_G19_s' + year + day + clock + '0' };
}

export function listedFiles(xml: string, starts: number[]) {
  const files = new Map<number, string>();
  const wanted = new Map(starts.map((t) => [glmFile(t).prefix, t]));
  for (const [, key, prefix] of xml.matchAll(
    /<Key>((GLM-L2-LCFA\/\d{4}\/\d{3}\/\d{2}\/OR_GLM-L2-LCFA_G19_s\d{14})_e\d{14}_c\d{14}\.nc)<\/Key>/g,
  )) {
    const start = wanted.get(prefix);
    if (start !== undefined) files.set(start, key);
  }
  return files;
}

export function decodeFlashes(
  start: number,
  lon: Float32Array,
  lat: Float32Array,
  time: Int16Array | Uint16Array,
  flags: Int16Array,
  scale: number,
  offset: number,
) {
  if (
    ![lat, time, flags].every((a) => a.length === lon.length) ||
    !(scale > 0) ||
    !Number.isFinite(offset) ||
    !Number.isFinite(scale)
  )
    throw Error('Invalid GLM columns');
  const points: Flash[] = [];
  for (let i = 0; i < lon.length; i++) {
    // NetCDF stores unsigned first-event offsets in signed shorts.
    const ms = Math.round(((time[i] & 0xffff) * scale + offset) * 1000);
    if (
      flags[i] === 0 &&
      Math.abs(lon[i]) <= 180 &&
      Math.abs(lat[i]) <= 90 &&
      ms >= -5000 &&
      ms <= interval
    )
      points.push([lon[i], lat[i], start + ms]);
  }
  return points;
}

export function windowStarts(end: number) {
  return Array.from({ length: windowMs / interval }, (_, i) => end - (i + 1) * interval);
}

export function flashWindow(frames: Map<number, Flash[]>, end: number) {
  const points: Flash[] = [];
  let latest = 0;
  const missing: number[] = [];
  for (const start of windowStarts(end)) {
    const frame = frames.get(start);
    if (!frame) {
      missing.push(start);
      continue;
    }
    latest ||= start + interval;
    for (const flash of frame) if (flash[2] > end - windowMs && flash[2] <= end) points.push(flash);
  }
  points.sort((a, b) => b[2] - a[2]);
  return { points, latest, missing };
}
