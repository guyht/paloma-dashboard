/* Field overlay renderer: one gridded weather field drawn *into* the chart.
 *
 * The live chart is a MapLibre raster (CHS ENC tiles or the Pi's own). A plain
 * raster layer can only alpha-blend, which fogs the chart. The design calls for
 * multiply at 55 %: multiply keeps the chart's own ink (contours, soundings,
 * coastline) dark — a dark line times a tint is still a dark line — so the
 * chart survives the wash instead of being covered by it.
 *
 * Multiply is baked against the chart pixels sampled underneath:
 *
 *   texture = chart * tint          (water only; transparent on land)
 *   drawn over the chart at alpha a = lerp(chart, chart*tint, a)
 *
 * which is exactly multiply at opacity a. Baking it (rather than a GPU blend
 * of an unknown backdrop) keeps the result correct when the renderer draws the
 * layer twice in one frame, and lets the opacity slider be a paint property.
 *
 * Water clipping: the texture's alpha is 0 wherever the chart's own pixels are
 * land (warm earth tones), so land is never tinted. The chart sample is cached
 * per view because it only changes when the chart or the view does.
 */
import type { Map as MapLibre, CanvasSource } from 'maplibre-gl'

export type Bounds = [number, number, number, number]
export type Texture = { width: number; height: number; data: Uint8ClampedArray }
export type ChartTiles = { url(z: number, x: number, y: number): string; min: number; max: number }
export const fieldId = 'paloma-weather-field'

const D2R = Math.PI / 180
const yMerc = (lat: number) => Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360))
const yLat = (y: number) => (Math.atan(Math.exp(y)) - Math.PI / 4) * 360 / Math.PI
const lon2tx = (lon: number, z: number) => (lon + 180) / 360 * Math.pow(2, z)
const lat2ty = (lat: number, z: number) => {
  const s = Math.sin(Math.max(-85.05112878, Math.min(85.05112878, lat)) * D2R)
  return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * Math.pow(2, z)
}
export const tx2lon = (x: number, z: number) => x / Math.pow(2, z) * 360 - 180
export const ty2lat = (y: number, z: number) => (Math.atan(Math.sinh(Math.PI * (1 - 2 * y / Math.pow(2, z))))) / D2R
/** LngLat to the world Mercator square MapLibre raster coordinates use. */
export const mercator = (lon: number, lat: number): [number, number] =>
  [(lon + 180) / 360, 0.5 - Math.log((1 + Math.sin(lat * D2R)) / (1 - Math.sin(lat * D2R))) / (4 * Math.PI)]

/* --- water / land classification ------------------------------------------
 * Charts paint land in a warm earth tone (ENC buff, tan, ochre) and water in
 * white or a cool tint; satellite imagery puts warm ground and cool sea in the
 * same relationship. Dark ink is never land: a black contour over water must
 * stay tinted-under, and a black sounding is not a headland.
 */
export function isLandPixel(r: number, g: number, b: number): boolean {
  const max = Math.max(r, g, b), min = Math.min(r, g, b)
  const l = (max + min) / 510
  if (l < 0.25) return false                 // dark ink, not a land fill
  if (max === min) return false              // neutral grey / white / black
  const d = max - min
  const denom = 255 - Math.abs(max + min - 255) || 1
  const s = d / denom
  if (s < 0.08) return false                 // near-neutral paper is water
  let h: number
  if (max === r) h = 60 * (((g - b) / d) % 6)
  else if (max === g) h = 60 * ((b - r) / d + 2)
  else h = 60 * ((r - g) / d + 4)
  if (h < 0) h += 360
  // Warm earth band: ochre/buff/tan/sand. Hues past 70° are green vegetation,
  // which is not a chart land fill and is not safe to call land on imagery.
  return h >= 18 && h <= 70
}

/** 255 = land, 0 = water, from a chart raster. */
export function landMask(chart: Texture): Uint8Array {
  const mask = new Uint8Array(chart.width * chart.height)
  const d = chart.data
  for (let i = 0, p = 0; i < mask.length; i++, p += 4) {
    mask[i] = isLandPixel(d[p], d[p + 1], d[p + 2]) ? 255 : 0
  }
  return mask
}

/* --- the field texture ---------------------------------------------------- */

export type FieldPaint = {
  width: number; height: number; bounds: Bounds
  /** value at a lon/lat, or null where the grid has no data */
  valueAt(lon: number, lat: number): number | null
  stops: readonly number[]
  palette: readonly (readonly [number, number, number])[]
  /** land mask sampled from the chart, 255 = land. null = unknown (no tint). */
  mask: Uint8Array | null
  /** the chart underneath, same size; the tint is multiplied into it */
  chart: Texture
  /** palettes may declare a floor below which the field is transparent */
  floor?: number
}

const clampLat = (v: number, s: number, n: number) => Math.min(n, Math.max(s, v))

/** Colourise the grid into an RGBA texture; alpha is water-only. */
export function paintField(p: FieldPaint): Texture {
  const data = new Uint8ClampedArray(p.width * p.height * 4)
  const image: Texture = { width: p.width, height: p.height, data }
  const chart = p.chart.data
  const [w, s, e, n] = p.bounds
  const yn = yMerc(n), ys = yMerc(s)
  const stops = p.stops, palette = p.palette
  for (let y = 0; y < p.height; y++) {
    const lat = clampLat(yLat(yn + (ys - yn) * y / Math.max(1, p.height - 1)), s, n)
    for (let x = 0; x < p.width; x++) {
      const i = y * p.width + x, o = i * 4
      if (p.mask && p.mask[i]) continue                 // land: never tinted
      const value = p.valueAt(w + (e - w) * x / Math.max(1, p.width - 1), lat)
      if (value === null || (p.floor !== undefined && value < p.floor)) continue
      let a = 0
      while (a < stops.length - 2 && value > stops[a + 1]) a++
      const span = stops[a + 1] - stops[a]
      const mix = Math.min(1, Math.max(0, span ? (value - stops[a]) / span : 0))
      const c0 = palette[a], c1 = palette[a + 1]
      const r = c0[0] * (1 - mix) + c1[0] * mix
      const g = c0[1] * (1 - mix) + c1[1] * mix
      const b = c0[2] * (1 - mix) + c1[2] * mix
      // multiply against the chart pixel that will sit underneath
      data[o] = r * chart[o] / 255
      data[o + 1] = g * chart[o + 1] / 255
      data[o + 2] = b * chart[o + 2] / 255
      data[o + 3] = 255
    }
  }
  return image
}

/** Linear cross-fade of two field textures, used between forecast frames. */
export function blendField(a: Texture, b: Texture, mix: number): Texture {
  const data = new Uint8ClampedArray(a.data.length)
  const t = Math.min(1, Math.max(0, mix))
  for (let i = 0; i < data.length; i += 4) {
    data[i] = a.data[i] * (1 - t) + b.data[i] * t
    data[i + 1] = a.data[i + 1] * (1 - t) + b.data[i + 1] * t
    data[i + 2] = a.data[i + 2] * (1 - t) + b.data[i + 2] * t
    data[i + 3] = a.data[i + 3] * (1 - t) + b.data[i + 3] * t
  }
  return { width: a.width, height: a.height, data }
}

/* --- sampling the chart underneath the field ------------------------------ */

const TILE = 256

/** Tile zoom whose pixels land near the field's own resolution. */
export function maskZoom(bounds: Bounds, width: number, tiles: ChartTiles): number {
  const lonPerPx = Math.abs(bounds[2] - bounds[0]) / Math.max(1, width)
  const ideal = Math.log2(360 / Math.max(1e-9, lonPerPx * TILE))
  return Math.round(Math.min(tiles.max, Math.max(tiles.min, ideal)))
}

function loadImage(url: string, signal?: AbortSignal): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.crossOrigin = 'anonymous'
    const timer = setTimeout(() => { image.src = ''; reject(new Error('Chart tile timeout')) }, 6000)
    const done = (fn: () => void) => { clearTimeout(timer); signal?.removeEventListener('abort', abort); fn() }
    const abort = () => { clearTimeout(timer); image.src = ''; reject(new DOMException('Cancelled', 'AbortError')) }
    signal?.addEventListener('abort', abort, { once: true })
    image.onload = () => done(() => resolve(image))
    image.onerror = () => done(() => reject(new Error('Chart tile unavailable')))
    image.src = url
  })
}

/**
 * Render the chart tiles under `bounds` into a raster of the field's own size,
 * so land is classified at the resolution it is drawn at. Returns null when
 * the chart cannot be read: without proof of water there is no tint.
 */
export async function sampleChart(
  tiles: ChartTiles, bounds: Bounds, width: number, height: number, signal?: AbortSignal
): Promise<Texture | null> {
  const [w, s, e, n] = bounds
  if (!(width > 0 && height > 0 && e > w && n > s)) return null
  let z = maskZoom(bounds, width, tiles)
  let range = tileRange(w, s, e, n, z)
  while (range.count > 48 && z > tiles.min) { z--; range = tileRange(w, s, e, n, z) }
  if (range.count > 48) return null
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) return null
  ctx.imageSmoothingEnabled = true
  const yn = yMerc(n), ys = yMerc(s)
  type Job = { x: number; y: number; px: number; py: number; pw: number; ph: number; promise: Promise<void> }
  const jobs: Job[] = []
  for (let x = range.x0; x <= range.x1; x++) {
    for (let y = range.y0; y <= range.y1; y++) {
      const lon0 = tx2lon(x, z), lon1 = tx2lon(x + 1, z)
      const lat0 = ty2lat(y + 1, z), lat1 = ty2lat(y, z)
      const px = (lon0 - w) / (e - w) * width
      const py = (yn - yMerc(lat1)) / (yn - ys) * height
      const pw = (lon1 - lon0) / (e - w) * width
      const ph = (yMerc(lat1) - yMerc(lat0)) / (yn - ys) * height
      // one pixel of overlap kills hairline seams between tiles
      jobs.push({
        x, y, px, py, pw, ph,
        promise: loadImage(tiles.url(z, x, y), signal).then(image => {
          ctx.drawImage(image, px, py, pw + 1, ph + 1)
        })
      })
    }
  }
  const results = await Promise.allSettled(jobs.map(job => job.promise))
  if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError')
  if (results.every(r => r.status === 'rejected')) return null
  // A tile that would not load is unverified ground: paint it as land so no
  // tint lands there, rather than dropping the whole field. On a busy helm one
  // slow tile must not blank the overlay.
  ctx.fillStyle = '#ceb88a'
  for (let i = 0; i < results.length; i++) {
    if (results[i].status !== 'rejected') continue
    const { px, py, pw, ph } = jobs[i]
    ctx.fillRect(Math.floor(px), Math.floor(py), Math.ceil(pw) + 1, Math.ceil(ph) + 1)
  }
  const data = ctx.getImageData(0, 0, width, height)
  return { width, height, data: data.data }
}

function tileRange(w: number, s: number, e: number, n: number, z: number) {
  const size = Math.pow(2, z)
  const clamp = (v: number) => Math.min(size - 1, Math.max(0, v))
  const x0 = clamp(Math.floor(lon2tx(w, z))), x1 = clamp(Math.floor(lon2tx(e, z)))
  const y0 = clamp(Math.floor(lat2ty(n, z))), y1 = clamp(Math.floor(lat2ty(s, z)))
  return { x0, x1, y0, y1, count: (x1 - x0 + 1) * (y1 - y0 + 1) }
}

/* --- the map layer -------------------------------------------------------- */

/**
 * One CanvasSource over the map's current view. The canvas holds a finished,
 * water-clipped, multiply-baked field; the map only has to alpha-blend it, so
 * opacity is a paint property and a frame change is a redraw of one canvas.
 */
export class FieldCanvas {
  readonly id = fieldId
  private map: MapLibre | null = null
  private canvas: HTMLCanvasElement | null = null
  private ctx: CanvasRenderingContext2D | null = null
  private bounds: Bounds | null = null
  opacity = 0.55
  lastImage: Texture | null = null
  private uploaded = false
  debug = { alpha: -1, width: 0, height: 0 }

  attach(map: MapLibre) {
    if (this.map === map && this.canvas) return this
    this.map = map
    if (!this.canvas) this.canvas = document.createElement('canvas')
    if (!this.ctx) this.ctx = this.canvas.getContext('2d')
    return this
  }

  private ensureLayer(width: number, height: number, bounds: Bounds) {
    const map = this.map
    if (!map || !this.canvas) return false
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width
      this.canvas.height = height
    }
    const coordinates = this.coordinates(bounds)
    const source = map.getSource(fieldId) as CanvasSource | undefined
    if (!map.getLayer(fieldId)) {
      if (!source) map.addSource(fieldId, { type: 'canvas', canvas: this.canvas, animate: false, coordinates })
      // Keep the field above the chart but below every decision layer.
      const above = ['paloma-weather-flow', 'paloma-weather-vectors', 'paloma-weather-isobars', 'paloma-weather-isobar-centres', 'paloma-weather-lightning']
        .find(id => map.getLayer(id))
      map.addLayer({
        id: fieldId, type: 'raster', source: fieldId,
        paint: { 'raster-opacity': this.opacity, 'raster-opacity-transition': { duration: 0 }, 'raster-fade-duration': 0, 'raster-resampling': 'linear' }
      }, above)
    } else if (source && this.bounds && String(this.bounds) !== String(bounds)) {
      source.setCoordinates(coordinates)
    }
    this.bounds = bounds
    return true
  }

  private coordinates(b: Bounds): [[number, number], [number, number], [number, number], [number, number]] {
    const [w, s, e, n] = b
    // CanvasSource takes LngLat corners, clockwise from the top-left.
    return [[w, n], [e, n], [e, s], [w, s]]
  }

  /** Draw a finished texture, optionally blending over the previous one. */
  draw(next: Texture, bounds: Bounds, previous: Texture | null, mix: number) {
    if (!this.ensureLayer(next.width, next.height, bounds) || !this.ctx) return
    // Nothing new to upload: the same texture at the same quad.
    if (!previous && this.lastImage === next && String(this.bounds) === String(bounds) && this.uploaded) return
    const image = previous && mix < 1
      ? new ImageData(new Uint8ClampedArray(blendField(previous, next, mix).data), next.width, next.height)
      : new ImageData(new Uint8ClampedArray(next.data), next.width, next.height)
    this.ctx.putImageData(image, 0, 0)
    this.lastImage = next
    this.debug = { alpha: 0, width: next.width, height: next.height }
    for (let p = 3; p < next.data.length; p += 4 * 97) if (next.data[p] > 0) this.debug.alpha++
    const source = this.map?.getSource(fieldId) as CanvasSource | undefined
    // CanvasSource uploads on play(); pause() stops it reading every frame.
    source?.play()
    source?.pause()
    this.uploaded = true
    this.map?.triggerRepaint()
  }

  setOpacity(value: number) {
    this.opacity = Math.min(1, Math.max(0, value))
    if (this.map?.getLayer(fieldId)) this.map.setPaintProperty(fieldId, 'raster-opacity', this.opacity)
  }

  detach() {
    const map = this.map
    if (map?.getStyle()) {
      if (map.getLayer(fieldId)) map.removeLayer(fieldId)
      if (map.getSource(fieldId)) map.removeSource(fieldId)
    }
    this.map = null
    this.bounds = null
    this.lastImage = null
  }
}
