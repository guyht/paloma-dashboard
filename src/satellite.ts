import { observationLayer, type ObservationLayer } from './observations';
export interface SatelliteLayer extends ObservationLayer {
  minzoom: number;
  maxzoom: number;
  maxAgeMs: number;
  attribution: string;
}
export interface SatelliteImage {
  layer: SatelliteLayer;
  url: string;
}

export function satelliteLayer(
  raw: unknown,
  base: URL,
): SatelliteLayer | undefined {
  const layer = observationLayer(raw, base, true);
  if (!layer) return;
  const metadata = raw as Partial<{
    minzoom: number;
    maxzoom: number;
    maxAgeMinutes: number;
    attribution: string;
  }>;
  const {
    minzoom = 0,
    maxzoom = 18,
    maxAgeMinutes = 60,
    attribution = '',
  } = metadata;
  if (
    !Number.isInteger(minzoom) ||
    !Number.isInteger(maxzoom) ||
    minzoom < 0 ||
    maxzoom > 24 ||
    maxzoom < minzoom ||
    !Number.isFinite(maxAgeMinutes) ||
    maxAgeMinutes <= 0 ||
    typeof attribution !== 'string'
  )
    return;
  return {
    ...layer,
    minzoom,
    maxzoom,
    maxAgeMs: maxAgeMinutes * 60000,
    attribution,
  };
}
