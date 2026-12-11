import circle from '@turf/circle';
import { anchorTrafficRadii, type Point } from './traffic';
import { trafficRanges } from './traffic-filters';

export function trafficRangeRadii(rangeOnly: boolean): readonly number[] {
  return rangeOnly ? anchorTrafficRadii : trafficRanges.slice(1);
}

export function trafficRangeRings(
  center: Point | undefined,
  radii: readonly number[],
): GeoJSON.FeatureCollection<GeoJSON.LineString> {
  return {
    type: 'FeatureCollection',
    features: center ? radii.map(radius => ({
      type: 'Feature',
      properties: { radius },
      geometry: {
        type: 'LineString',
        coordinates: circle(center, radius * 1852, { units: 'meters', steps: 96 }).geometry.coordinates[0],
      },
    })) : [],
  };
}
