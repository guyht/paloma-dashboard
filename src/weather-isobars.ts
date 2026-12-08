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
