import { nearLongitude } from './navigation';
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

export function trackCoordinates(rows: RecordPoint[]): Point[] {
  let previous = rows[0]?.position[0];
  return rows.map(({ position: [lon, lat] }) => {
    previous = nearLongitude(lon, previous);
    return [previous, lat];
  });
}

export function replayLines(rows: RecordPoint[], cursor: number): GeoJSON.Feature<GeoJSON.LineString>[] {
  const features: GeoJSON.Feature<GeoJSON.LineString>[] = [];
  if (!rows[cursor]) return features;
  let offset = 0;
  for (const segment of trackSegments(rows)) {
    const path = trackCoordinates(segment);
    const split = Math.max(0, Math.min(cursor - offset, path.length - 1));
    if (split > 0) features.push({
      type: 'Feature', properties: {},
      geometry: { type: 'LineString', coordinates: path.slice(0, split + 1) },
    });
    if (split < path.length - 1) features.push({
      type: 'Feature', properties: { after: true },
      geometry: { type: 'LineString', coordinates: path.slice(split) },
    });
    offset += path.length;
  }
  return features;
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
    const coordinates = trackCoordinates(fixes);
    let previousBand = -1;
    let segment: Point[] = [];
    for (let i = 1; i < fixes.length; i++) {
      const band = speedBand(fixes[i]);
      if (band !== previousBand) {
        segment = [coordinates[i - 1]];
        features.push({
          type: 'Feature',
          properties: { colour: speedBands[band].colour },
          geometry: { type: 'LineString', coordinates: segment },
        });
        previousBand = band;
      }
      segment.push(coordinates[i]);
    }
  }
  return { type: 'FeatureCollection', features };
}
