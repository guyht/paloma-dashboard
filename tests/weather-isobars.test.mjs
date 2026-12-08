import test from 'node:test'
import assert from 'node:assert/strict'
import { isobars, isobarCentres, joinSegments, placeIsobarLabels } from '../src/weather-isobars.ts'

// A synthetic pressure grid over the Caribbean, pressure in hPa.
function grid(values, width, height) {
  return { bounds: [-85, 4, -70, 17], width, height, kind: 'forecast', run: 0, frames: [], id: 'pressure', values: Float32Array.from(values) }
}
function field(width, height, fn) {
  const values = []
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) values.push(fn(x, y))
  return grid(values, width, height)
}

test('isobars land on 4 hPa multiples between the grid minimum and maximum', () => {
  const layer = field(41, 31, x => 1004 + x)
  const levels = isobars(layer, layer)
  assert.deepEqual(levels.map(l => l.level), [1008, 1012, 1016, 1020, 1024, 1028, 1032, 1036, 1040])
  assert.ok(levels.every(l => l.level % 4 === 0))
  // A west-to-east ramp is a set of near-vertical lines, one per level.
  for (const level of levels) {
    assert.ok(level.lines.length > 0)
    for (const [[lonA], [lonB]] of level.lines) assert.ok(Math.abs(lonA - lonB) < 0.01)
  }
})

test('marching squares interpolates between cells and skips missing data', () => {
  // 2x2 grid: 1000, 1010 / 1000, 1010 -> the 1008 isobar crosses the middle.
  const layer = field(2, 2, (x) => x === 0 ? 1000 : 1010)
  const line = isobars(layer, layer).find(level => level.level === 1008)
  assert.ok(line, 'the 1008 isobar exists')
  const [[lon, lat]] = line.lines[0]
  assert.ok(Math.abs(lon - (-85 + 15 * 0.8)) < 0.01, 'line is interpolated 80% of the way east')
  assert.ok(Number.isFinite(lat))
  const holes = grid([1000, 1010, NaN, 1010], 2, 2)
  assert.deepEqual(isobars(holes, holes), [], 'a cell with missing data draws nothing')
})

test('a flat field has no contours and no pressure centre', () => {
  const layer = field(20, 20, () => 1013)
  assert.deepEqual(isobars(layer, layer), [])
  assert.deepEqual(isobarCentres(layer, layer), [])
})

test('a bowl is a real low with a closed contour; a ramp is neither', () => {
  const bowl = field(41, 41, (x, y) => 1000 + ((x - 20) ** 2 + (y - 20) ** 2) / 12)
  const centres = isobarCentres(bowl, bowl)
  assert.equal(centres.length, 1)
  assert.equal(centres[0].kind, 'L')
  assert.ok(Math.abs(centres[0].lon - -77.5) < 0.5)
  assert.ok(Math.abs(centres[0].lat - 10.5) < 0.5)
  assert.ok(isobars(bowl, bowl).find(level => level.level === 1004).lines.length >= 8, 'the innermost contour is a closed ring')

  const hill = field(41, 41, (x, y) => 1040 - ((x - 20) ** 2 + (y - 20) ** 2) / 12)
  const highs = isobarCentres(hill, hill)
  assert.equal(highs.length, 1)
  assert.equal(highs[0].kind, 'H')

  const ramp = field(41, 41, (x, y) => 1000 + x + y)
  assert.deepEqual(isobarCentres(ramp, ramp), [], 'a monotonic slope is never a local extremum')
})

test('a sub-quantum wobble stays below the prominence bar and is not marked', () => {
  const noisy = field(41, 41, (x, y) => 1013 + Math.sin(x / 3) * 0.02 + Math.cos(y / 4) * 0.02)
  assert.deepEqual(isobarCentres(noisy, noisy), [])
})

test('contour segments join end to end so labels can be walked along a line', () => {
  const bowl = field(41, 41, (x, y) => 1000 + ((x - 20) ** 2 + (y - 20) ** 2) / 12)
  const inner = isobars(bowl, bowl).find(level => level.level === 1004)
  assert.ok(inner)
  const key = p => p[0].toFixed(6) + ',' + p[1].toFixed(6)
  const ends = new Map()
  for (const [a, b] of inner.lines) {
    for (const point of [key(a), key(b)]) ends.set(point, (ends.get(point) ?? 0) + 1)
  }
  assert.ok([...ends.values()].every(count => count === 2), 'the innermost ring is a closed, joinable polyline')
})

test('segments that share an endpoint join into one polyline, whatever order they arrive in', () => {
  const a = [0, 0], b = [1, 0], c = [1, 1], d = [0, 1]
  const joined = joinSegments([[c, d], [a, b], [b, c], [d, a]])
  assert.equal(joined.length, 1)
  assert.equal(joined[0].length, 5)
  assert.deepEqual(joined[0][0], joined[0][4], 'the ring closes back on its start')
  const disjoint = joinSegments([[a, b], [c, d]])
  assert.equal(disjoint.length, 2)
})

const projectFor = (width, height) => (lon, lat) => {
  // The test grids span lon -85..-70 and lat 4..17.
  return [(lon + 85) / 15 * width, (17 - lat) / 13 * height]
}

test('a label sits on its own contour and inside the viewport', () => {
  const layer = field(41, 31, (x) => 1004 + x * 0.8)
  const levels = isobars(layer, layer)
  const labels = placeIsobarLabels(levels, projectFor(1024, 768), { width: 1024, height: 768 })
  assert.ok(labels.length > 0)
  assert.deepEqual([...new Set(labels.map(l => l.level))].length, labels.length, 'one label per level')
  for (const label of labels) {
    assert.ok(label.x >= 6 && label.y >= 6 && label.x + label.w <= 1018 && label.y + label.h <= 762)
    assert.equal(label.level % 4, 0)
  }
})

test('labels never overlap, however many contours cross the same point', () => {
  // Twenty levels share one identical contour: a stacker would pile twenty
  // labels on the same pixel, so only one may survive.
  const levels = Array.from({ length: 20 }, (_, i) => ({
    level: 1000 + i * 4,
    lines: [[[-79, 16], [-79, 5]]],
  }))
  const width = 1024, height = 768
  const labels = placeIsobarLabels(levels, projectFor(width, height), { width, height })
  assert.equal(labels.length, 1, 'only one of twenty coincident labels survives')
  // Twenty near-parallel contours: each label must still find its own box.
  const parallel = levels.map((l, i) => ({ level: l.level, lines: [[[-79 + i * 0.4, 16], [-79 + i * 0.4, 5]]] }))
  const boxes = placeIsobarLabels(parallel, projectFor(width, height), { width, height })
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
    const a = boxes[i], b = boxes[j]
    const hit = a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
    assert.equal(hit, false, `labels ${a.level} and ${b.level} must not overlap`)
  }
})

test('a centre badge is reserved space: no label is placed under the L/H marker', () => {
  const layer = field(41, 41, (x, y) => 1000 + ((x - 20) ** 2 + (y - 20) ** 2) / 12)
  const levels = isobars(layer, layer)
  const width = 1024, height = 768
  const centre = isobarCentres(layer, layer)[0]
  assert.ok(centre)
  const [cx, cy] = projectFor(width, height)(centre.lon, centre.lat)
  const reserved = [{ level: 0, x: cx - 10, y: cy - 10, w: 20, h: 20 }]
  const labels = placeIsobarLabels(levels, projectFor(width, height), { width, height, reserved })
  for (const label of labels) {
    const hit = label.x < cx + 10 && cx - 10 < label.x + label.w && label.y < cy + 10 && cy - 10 < label.y + label.h
    assert.equal(hit, false, `label ${label.level} must clear the centre badge`)
  }
})
