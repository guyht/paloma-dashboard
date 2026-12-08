import type { LayerId, Manifest } from './weather-data'

// The layer sheet's contract, kept out of the DOM so it can be tested directly:
// one field at a time, grouped tiles, an honest availability badge for every
// layer, and a remembered field per helm mode.
export type FieldMode = 'sail' | 'anchor'
export type LayerGroup = 'Wind & air' | 'Sea' | 'Sky'
export type LayerTile = { id: LayerId; label: string; sub: string; group: LayerGroup }

export const layerGroups: LayerGroup[] = ['Wind & air', 'Sea', 'Sky']

export const layerTiles: LayerTile[] = [
  { id: 'wind', label: 'Wind', sub: 'SUSTAINED · KN', group: 'Wind & air' },
  { id: 'gust', label: 'Gusts', sub: 'KN', group: 'Wind & air' },
  { id: 'pressure', label: 'Pressure', sub: 'HPA + ISOBARS', group: 'Wind & air' },
  { id: 'wave', label: 'Waves', sub: 'HEIGHT · M', group: 'Sea' },
  { id: 'wavePeriod', label: 'Wave period', sub: 'SECONDS', group: 'Sea' },
  { id: 'waveDirection', label: 'Wave direction', sub: 'DEGREES', group: 'Sea' },
  { id: 'swell', label: 'Swell', sub: 'HEIGHT · M', group: 'Sea' },
  { id: 'swellPeriod', label: 'Swell period', sub: 'SECONDS', group: 'Sea' },
  { id: 'swellDirection', label: 'Swell direction', sub: 'DEGREES', group: 'Sea' },
  { id: 'current', label: 'Currents', sub: 'TIDAL + OCEAN · KN', group: 'Sea' },
  { id: 'precip', label: 'Rain', sub: 'MM/H', group: 'Sky' },
  { id: 'radar', label: 'Radar', sub: 'DBZ · OBSERVED', group: 'Sky' },
  { id: 'lightning', label: 'Lightning', sub: 'STRIKES · 30 MIN', group: 'Sky' }
]

// Sail shows wind, anchor shows swell: the two things a watch is read for.
export const defaultField: Record<FieldMode, LayerId> = { sail: 'wind', anchor: 'swell' }
export const fieldModes: FieldMode[] = ['sail', 'anchor']

export type Availability = { available: boolean; badge: string; reason: string; warn: boolean }

/**
 * Every layer keeps a visible tile. A layer the feed does not carry stays on
 * screen, disabled, with the reason in its own words rather than silently
 * vanishing — a missing tile reads as "this cannot be chosen" and a disabled
 * one reads as "this feed does not have it".
 */
export function availability(manifest: Manifest | null, id: LayerId): Availability {
  if (!manifest) return { available: false, badge: 'WAIT', reason: 'Waiting for the weather feed', warn: false }
  const layer = manifest.layers[id]
  if (!layer) {
    const optional = id === 'radar' || id === 'lightning'
    return { available: false, badge: 'NO FEED', reason: optional ? 'Not in this feed' : 'Not supplied by this feed', warn: true }
  }
  if (manifest.preview) return { available: true, badge: 'PREVIEW', reason: 'Simulated field, not for navigation', warn: false }
  return layer.kind === 'observed'
    ? { available: true, badge: 'OBSERVED', reason: 'Observed layer', warn: false }
    : { available: true, badge: 'FORECAST', reason: 'Forecast layer', warn: false }
}

export const fieldStorageKey = (mode: FieldMode): string => 'paloma-weather-field:' + mode

/** The helm's view mode. The dashboard calls the sailing mode "underway". */
export function modeFromMap(value: string | null | undefined): FieldMode {
  return value === 'underway' ? 'sail' : 'anchor'
}

/**
 * Stored choice for this mode, else the mode's default, else the first layer
 * this feed can actually draw. A stored layer the feed has dropped must never
 * leave the sheet pointing at nothing.
 */
export function resolveField(mode: FieldMode, manifest: Manifest | null, stored: string | null | undefined): LayerId {
  const usable = (id: string): boolean => Boolean(manifest?.layers[id as LayerId])
  const known = layerTiles.some(tile => tile.id === stored)
  if (stored && known && usable(stored)) return stored as LayerId
  if (usable(defaultField[mode])) return defaultField[mode]
  return layerTiles.find(tile => usable(tile.id))?.id ?? 'wind'
}

export type OverlayId = 'isobars' | 'arrows' | 'route' | 'waypoints' | 'ais' | 'strikes'
export type OverlayState = Record<OverlayId, boolean>
// Isobars and the wind arrows are part of the approved reading; the boat's own
// route, waypoints and AIS targets were always drawn, so they stay on until the
// watch turns them off. Strikes need a lightning layer the feed may not carry.
export const defaultOverlays: OverlayState = { isobars: true, arrows: true, route: true, waypoints: true, ais: true, strikes: false }
export const overlayLabels: Record<OverlayId, string> = {
  isobars: 'Isobars', arrows: 'Wind arrows', route: 'Our route', waypoints: 'Waypoints', ais: 'AIS traffic', strikes: 'Strike animation'
}

export function readOverlays(raw: string | null | undefined): OverlayState {
  if (!raw) return { ...defaultOverlays }
  try {
    const value = JSON.parse(raw) as Partial<Record<string, unknown>>
    const out = { ...defaultOverlays }
    for (const id of Object.keys(out) as OverlayId[]) if (typeof value[id] === 'boolean') out[id] = value[id] as boolean
    return out
  } catch { return { ...defaultOverlays } }
}

/**
 * An overlay that needs a layer this feed does not carry says so instead of
 * pretending to work. Everything else is always available on top of the field.
 */
export function overlayAvailability(manifest: Manifest | null, id: OverlayId): { available: boolean; reason: string } {
  if (id === 'strikes' && !manifest?.layers.lightning) return { available: false, reason: 'No lightning in this feed' }
  if (id === 'isobars' && manifest && !manifest.layers.pressure) return { available: false, reason: 'No pressure in this feed' }
  return { available: true, reason: '' }
}
