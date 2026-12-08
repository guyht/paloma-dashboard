import type { Grid, Layer } from './weather-data'

// Isobars are an overlay derived from the pressure grid, not from the active
// field layer. Everything here is pure so it can be tested without a map.
export type IsobarLevel = { level: number; lines: [number, number][][] }
export type IsobarCentre = { kind: 'L' | 'H'; lon: number; lat: number; value: number }

const lonAt = (layer: Layer, x: number) => {
  const [w, , e] = layer.bounds
  return w + (e - w) * x / Math.max(1, layer.width - 1)
}
const latAt = (layer: Layer, y: number) => {
  const [, s, , n] = layer.bounds
  return n - (n - s) * y / Math.max(1, layer.height - 1)
}

// One marching-squares pass per level. Cells are tested against the level with
// a half-bit threshold so a value that lands exactly on the line still closes.
export function isobars(layer: Layer, grid: Grid, step = 4): IsobarLevel[] {
  const { width, height } = layer
  const values = grid.values
  if (width < 2 || height < 2) return []
  let min = Infinity, max = -Infinity
  for (let i = 0; i < values.length; i++) {
    const v = values[i]
    if (!Number.isFinite(v)) continue
    if (v < min) min = v
    if (v > max) max = v
  }
  if (!Number.isFinite(min) || !Number.isFinite(max) || min === max) return []
  // A level that exactly equals the grid minimum or maximum is degenerate
  // (the contour would hug the boundary), so only strict interior levels draw.
  const first = Math.ceil((min + 1e-6) / step) * step
  const result: IsobarLevel[] = []
  for (let level = first; level < max; level += step) {
    const lines: [number, number][][] = []
    for (let y = 0; y < height - 1; y++) {
      for (let x = 0; x < width - 1; x++) {
        const i00 = y * width + x, i10 = i00 + 1, i01 = i00 + width, i11 = i01 + 1
        const v00 = values[i00], v10 = values[i10], v01 = values[i01], v11 = values[i11]
        if (!Number.isFinite(v00) || !Number.isFinite(v10) || !Number.isFinite(v01) || !Number.isFinite(v11)) continue
        const index = (v00 > level ? 1 : 0) | (v10 > level ? 2 : 0) | (v11 > level ? 4 : 0) | (v01 > level ? 8 : 0)
        if (index === 0 || index === 15) continue
        const top = (): [number, number] => {
          const t = (level - v00) / (v10 - v00)
          return [lonAt(layer, x + t), latAt(layer, y)]
        }
        const right = (): [number, number] => {
          const t = (level - v10) / (v11 - v10)
          return [lonAt(layer, x + 1), latAt(layer, y + t)]
        }
        const bottom = (): [number, number] => {
          const t = (level - v01) / (v11 - v01)
          return [lonAt(layer, x + t), latAt(layer, y + 1)]
        }
        const left = (): [number, number] => {
          const t = (level - v00) / (v01 - v00)
          return [lonAt(layer, x), latAt(layer, y + t)]
        }
        switch (index) {
          case 1: case 14: lines.push([left(), top()]); break
          case 2: case 13: lines.push([top(), right()]); break
          case 3: case 12: lines.push([left(), right()]); break
          case 4: case 11: lines.push([right(), bottom()]); break
          case 5: lines.push([left(), top()]); lines.push([right(), bottom()]); break
          case 6: case 9: lines.push([top(), bottom()]); break
          case 7: case 8: lines.push([left(), bottom()]); break
          case 10: lines.push([left(), bottom()]); lines.push([top(), right()]); break
        }
      }
    }
    if (lines.length) result.push({ level, lines })
  }
  return result
}

const kmBetween = (aLon: number, aLat: number, bLon: number, bLat: number) => {
  const mean = (aLat + bLat) * Math.PI / 360
  const dx = (bLon - aLon) * 111.32 * Math.cos(mean)
  const dy = (bLat - aLat) * 110.57
  return Math.hypot(dx, dy)
}

// A centre marker is only honest if the cell is lower (or higher) than every
// neighbour inside `radius` and the surrounding ring is clearly away from it.
// A monotonic slope therefore produces nothing, and flat grid cells never
// become a fake low.
export function isobarCentres(layer: Layer, grid: Grid, radius = 2, prominence = 0.05): IsobarCentre[] {
  const { width, height } = layer
  const values = grid.values
  if (width < radius * 2 + 3 || height < radius * 2 + 3) return []
  const ring = radius * 3
  if (width < ring * 2 + 3 || height < ring * 2 + 3) return []
  const found: IsobarCentre[] = []
  for (let y = ring + 1; y < height - ring - 1; y++) {
    for (let x = ring + 1; x < width - ring - 1; x++) {
      const v = values[y * width + x]
      if (!Number.isFinite(v)) continue
      let low = true, high = true
      for (let dy = -radius; dy <= radius && (low || high); dy++) {
        for (let dx = -radius; dx <= radius; dx++) {
          if (!dx && !dy) continue
          const n = values[(y + dy) * width + x + dx]
          if (!Number.isFinite(n)) { low = false; high = false; break }
          if (n < v) low = false
          if (n > v) high = false
          if (!low && !high) break
        }
      }
      // Sample the square ring outside the 5x5 window once. A flat plateau is
      // equal all the way out, a real closed centre is not, and a monotonic
      // slope was already rejected above.
      const around: [number, number][] = []
      for (let i = -ring; i <= ring; i++) around.push([x + i, y - ring], [x + i, y + ring], [x - ring, y + i], [x + ring, y + i])
      const ringValues: number[] = []
      for (const [cx, cy] of around) {
        if (cx < 0 || cy < 0 || cx >= width || cy >= height) continue
        const n = values[cy * width + cx]
        if (Number.isFinite(n)) ringValues.push(n)
      }
      if (!ringValues.length) continue
      const ringHigher = ringValues.filter(n => n > v).length
      const ringLower = ringValues.filter(n => n < v).length
      if (low && ringHigher < 3) low = false
      if (high && ringLower < 3) high = false
      if (!low && !high) continue
      const surround = ringValues.reduce((total, n) => total + n, 0) / ringValues.length
      if (low && surround - v >= prominence) found.push({ kind: 'L', lon: lonAt(layer, x), lat: latAt(layer, y), value: v })
      if (high && v - surround >= prominence) found.push({ kind: 'H', lon: lonAt(layer, x), lat: latAt(layer, y), value: v })
    }
  }
  // One marker per feature: of two centres of the same kind closer than 40 km,
  // keep the stronger. A low and a high near each other are separate features.
  const picked: IsobarCentre[] = []
  for (const candidate of found) {
    const near = picked.findIndex(p => p.kind === candidate.kind && kmBetween(p.lon, p.lat, candidate.lon, candidate.lat) < 40)
    if (near < 0) { picked.push(candidate); continue }
    const strength = (c: IsobarCentre) => c.kind === 'L' ? -c.value : c.value
    if (strength(candidate) > strength(picked[near])) picked[near] = candidate
  }
  return picked
}

export type IsobarLabel = { text: string; x: number; y: number; width: number; height: number; kind: 'value' | 'centre' }
export type ScreenPoint = [number, number]

// Liang-Barsky clip of a screen-space segment to the view rectangle. A weather
// grid can span tens of degrees while the helm view is a few hundred metres
// wide, so most segments cross the view without either end being on screen.
export function clipSegment(a: ScreenPoint, b: ScreenPoint, width: number, height: number): [ScreenPoint, ScreenPoint] | null {
  let t0 = 0, t1 = 1
  const dx = b[0] - a[0], dy = b[1] - a[1]
  const p = [-dx, dx, -dy, dy]
  const q = [a[0], width - a[0], a[1], height - a[1]]
  for (let i = 0; i < 4; i++) {
    if (p[i] === 0) {
      if (q[i] < 0) return null
      continue
    }
    const r = q[i] / p[i]
    if (p[i] < 0) {
      if (r > t1) return null
      if (r > t0) t0 = r
    } else {
      if (r < t0) return null
      if (r < t1) t1 = r
    }
  }
  return [[a[0] + t0 * dx, a[1] + t0 * dy], [a[0] + t1 * dx, a[1] + t1 * dy]]
}

// Labels are placed in screen space. A candidate that would overlap a chip
// already placed, or a centre badge, is dropped rather than stacked; centres
// are reserved first so a number can never cover an L/H.
export function placeIsobarLabels(
  levels: IsobarLevel[],
  centres: IsobarCentre[],
  project: (lon: number, lat: number) => ScreenPoint,
  measure: (text: string) => number,
  viewWidth: number,
  viewHeight: number
): IsobarLabel[] {
  const labels: IsobarLabel[] = []
  const overlaps = (a: IsobarLabel, b: IsobarLabel) =>
    a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y
  const place = (x: number, y: number, text: string, kind: IsobarLabel['kind'], width: number, height: number) => {
    if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || y < 0 || x > viewWidth || y > viewHeight) return false
    const label: IsobarLabel = { text, kind, x: x - width / 2, y: y - height / 2, width, height }
    if (labels.some(other => overlaps(label, other))) return false
    labels.push(label)
    return true
  }
  for (const centre of centres) {
    const [x, y] = project(centre.lon, centre.lat)
    place(x, y, centre.kind, 'centre', 22, 22)
  }
  for (const level of levels) {
    const text = String(level.level)
    // Prefer crossings near the middle of the chart; edge-hugging labels read
    // as stray numbers and get cut by the chart frame.
    const candidates: { x: number; y: number }[] = []
    for (const [a, b] of level.lines) {
      const clipped = clipSegment(project(a[0], a[1]), project(b[0], b[1]), viewWidth, viewHeight)
      if (!clipped) continue
      const [start, end] = clipped
      if (Math.hypot(end[0] - start[0], end[1] - start[1]) < 6) continue
      candidates.push({ x: (start[0] + end[0]) / 2, y: (start[1] + end[1]) / 2 })
    }
    candidates.sort((a, b) => Math.hypot(a.x - viewWidth / 2, a.y - viewHeight / 2) - Math.hypot(b.x - viewWidth / 2, b.y - viewHeight / 2))
    let placed = 0
    // One number per contour. Marching squares hands us many short segments of
    // the same line, so a second label on the nearest neighbouring segment
    // lands a few pixels away and reads as a duplicate ("1028 1028"). Keep the
    // second label only when it is far enough along the line to carry new
    // information — the mockup spreads repeats, it does not stack them.
    const sameLevel: IsobarLabel[] = []
    for (const candidate of candidates) {
      if (placed >= 2) break
      if (sameLevel.some(other => Math.hypot(other.x + other.width / 2 - candidate.x, other.y + other.height / 2 - candidate.y) < Math.max(96, viewWidth * 0.16))) continue
      if (place(candidate.x, candidate.y, text, 'value', measure(text) + 8, 17)) {
        placed++
        sameLevel.push(labels[labels.length - 1])
      }
    }
  }
  return labels
}
