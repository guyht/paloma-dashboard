import { trackSegments, type RecordPoint } from './records';
import type { Point } from './traffic';

const fixClock = new Intl.DateTimeFormat('en-GB', {
  month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit',
  second: '2-digit', timeZone: 'UTC', timeZoneName: 'short',
});
export function trackTime(time: number) {
  return fixClock.format(time);
}

export const speedBands = [
  { label: '< 3', colour: '#377796' },
  { label: '3–6', colour: '#18877e' },
  { label: '6–9', colour: '#b27612' },
  { label: '9+', colour: '#be542e' },
  { label: 'No SOG', colour: '#76828a' },
] as const;

function speedBand(row: RecordPoint) {
  const speed = (row.readings['navigation.speedOverGround'] * 3600) / 1852;
  return Number.isFinite(speed) && speed >= 0 ? Math.min(3, Math.floor(speed / 3)) : 4;
}

export function savedTrackFeatures(
  rows: RecordPoint[],
): GeoJSON.FeatureCollection {
  const features: GeoJSON.Feature[] = [];
  for (const fixes of trackSegments(rows)) {
    if (fixes.length === 1) {
      const fix = fixes[0];
      features.push({
        type: 'Feature',
        properties: { colour: speedBands[speedBand(fix)].colour },
        geometry: { type: 'Point', coordinates: fix.position },
      });
      continue;
    }
    let previous: Point | undefined;
    let previousBand = -1;
    let segment: Point[] = [];
    for (const row of fixes) {
      const [lon, lat] = row.position;
      const point: Point = [
        previous ? lon + 360 * Math.round((previous[0] - lon) / 360) : lon,
        lat,
      ];
      if (previous) {
        const band = speedBand(row);
        if (band !== previousBand) {
          segment = [previous];
          features.push({
            type: 'Feature',
            properties: { colour: speedBands[band].colour },
            geometry: { type: 'LineString', coordinates: segment },
          });
          previousBand = band;
        }
        segment.push(point);
      }
      previous = point;
    }
  }
  return { type: 'FeatureCollection', features };
}
