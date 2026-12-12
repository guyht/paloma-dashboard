import type { Point } from './traffic';
import { leg } from './routes.svelte';
export function radarScans(
  data: { host: string; radar: { past: { path: string; time: number }[] } },
  now: number,
) {
  if (data.host !== 'https://tilecache.rainviewer.com')
    throw Error('Unexpected tile host');
  const scans = data.radar.past
    .filter(
      (s) =>
        /^\/v2\/radar\/[a-z0-9]+$/i.test(s.path) &&
        s.time * 1000 <= now &&
        now - s.time * 1000 < 90 * 60000,
    )
    .sort((a, b) => a.time - b.time)
    .slice(-7);
  const latest = scans.at(-1);
  if (!latest || now - latest.time * 1000 >= 30 * 60000)
    throw Error('No recent scan');
  return scans.map((scan) => ({
    url: data.host + scan.path + '/256/{z}/{x}/{y}/2/1_1.png',
    time: scan.time * 1000,
    expires: latest.time * 1000 + 30 * 60000,
    historical: scan.time !== latest.time,
  }));
}
export function lightningTime(bytes: ArrayBuffer) {
  const stamp = /GLM:(\d{4})(\d{3})(\d{2})(\d{2})/.exec(
    new TextDecoder().decode(bytes.slice(0, 512)),
  );
  if (!stamp) throw Error('Missing GLM timestamp');
  return Date.UTC(+stamp[1], 0, +stamp[2], +stamp[3], +stamp[4]);
}
export function nearbyReports(text: string, point: Point, now: number) {
  return text
    .split('\n')
    .flatMap((line) => {
      const [id, lat, lon, y, m, d, h, min, dir, speed, gust, height, period] =
        line.trim().split(/\s+/);
      if (
        !/^[a-z0-9]{3,10}$/i.test(id) ||
        !(Math.abs(+lat) <= 90 && Math.abs(+lon) <= 180)
      )
        return [];
      const time = Date.UTC(+y, +m - 1, +d, +h, +min);
      const distance = leg(point, [+lon, +lat]).nm;
      if (
        !(now >= time && now - time < 7200000 && distance <= 500) ||
        !(+speed >= 0 || +height >= 0)
      )
        return [];
      return [
        {
          id,
          time,
          distance,
          wind: +speed >= 0 ? Math.round((+speed * 3.6) / 1.852) : undefined,
          direction: +dir >= 0 ? +dir : undefined,
          gust: +gust >= 0 ? Math.round((+gust * 3.6) / 1.852) : undefined,
          waves: +height >= 0 ? +height : undefined,
          period: +period > 0 ? +period : undefined,
        },
      ];
    })
    .sort((a, b) => a.distance - b.distance)
    .slice(0, 3);
}
