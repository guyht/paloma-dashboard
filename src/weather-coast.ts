import type { Point } from './traffic';
import type { Layer } from './weather';
import { nearLongitude } from './navigation';

export type CoastGeometry = GeoJSON.Feature<GeoJSON.Geometry> | GeoJSON.FeatureCollection;
type Bounds = Layer['bounds'];
interface CoastPolygon {
  rings: GeoJSON.Position[][];
  bounds: Bounds;
}
interface LandMask {
  canvas: HTMLCanvasElement;
  contains: (point: Point) => boolean;
}

function indexCoast(coast: CoastGeometry): CoastPolygon[] {
  const geometries = coast.type === 'FeatureCollection' ? coast.features.map(feature => feature.geometry) : [coast.geometry];
  return geometries.flatMap(geometry => {
    if (geometry?.type !== 'Polygon' && geometry?.type !== 'MultiPolygon') return [];
    const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
    return polygons.map(rings => {
      const bounds: Bounds = [Infinity, Infinity, -Infinity, -Infinity];
      for (const [longitude, latitude] of rings[0] ?? []) {
        bounds[0] = Math.min(bounds[0], longitude);
        bounds[1] = Math.min(bounds[1], latitude);
        bounds[2] = Math.max(bounds[2], longitude);
        bounds[3] = Math.max(bounds[3], latitude);
      }
      return { rings, bounds };
    });
  });
}

export class WeatherCoast {
  private polygons?: CoastPolygon[];
  private readonly masks = new Map<string, LandMask>();

  constructor(private readonly coast: CoastGeometry) {}

  mask(bounds: Bounds): LandMask {
    const key = bounds.join(',');
    const known = this.masks.get(key);
    if (known) return known;
    const [west, south, east, north] = bounds;
    const canvas = document.createElement('canvas');
    canvas.width = 768;
    canvas.height = Math.round(Math.max(128, Math.min(768, 768 * (north - south) / (east - west))));
    const { width, height } = canvas;
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    const x = (longitude: number) => (longitude - west) / (east - west) * width;
    const y = (latitude: number) => (north - latitude) / (north - south) * height;

    for (const polygon of (this.polygons ??= indexCoast(this.coast))) {
      const [left, bottom, right, top] = polygon.bounds;
      if (bottom >= north || top <= south) continue;
      const firstWorld = Math.ceil((west - right) / 360);
      const lastWorld = Math.floor((east - left) / 360);
      for (let world = firstWorld; world <= lastWorld; world++) {
        const offset = world * 360;
        ctx.beginPath();
        for (const ring of polygon.rings) {
          const start = ring[0];
          if (!start) continue;
          ctx.moveTo(x(start[0] + offset), y(start[1]));
          for (const [longitude, latitude] of ring.slice(1))
            ctx.lineTo(x(longitude + offset), y(latitude));
          ctx.closePath();
        }
        ctx.fill('evenodd');
      }
    }

    const pixels = ctx.getImageData(0, 0, width, height).data;
    const result: LandMask = {
      canvas,
      contains(point) {
        const column = Math.floor(x(nearLongitude(point[0], (west + east) / 2)));
        const row = Math.floor(y(point[1]));
        return column >= 0 && column < width && row >= 0 && row < height &&
          pixels[(row * width + column) * 4 + 3] > 127;
      },
    };
    if (this.masks.size >= 4) this.masks.delete(this.masks.keys().next().value!);
    this.masks.set(key, result);
    return result;
  }
}

export function clearForecastOverLand(field: HTMLCanvasElement, mask: LandMask) {
  const image = document.createElement('canvas');
  image.width = Math.max(field.width, mask.canvas.width);
  image.height = Math.max(field.height, mask.canvas.height);
  const ctx = image.getContext('2d')!;
  ctx.drawImage(field, 0, 0, image.width, image.height);
  ctx.globalCompositeOperation = 'destination-out';
  ctx.drawImage(mask.canvas, 0, 0, image.width, image.height);
  return image;
}
