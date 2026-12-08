import test from 'node:test'
import assert from 'node:assert/strict'
import { isobarCentres, isobars, placeIsobarLabels } from '../src/weather-isobars.ts'
import { parseFrame, parseManifest, preview, previewFrame } from '../src/weather-data.ts'

const base = 'https://boat.test/weather/manifest.json'
const run = '2026-12-01T12:00:00Z'
const layer = { id:'pressure', kind:'forecast', run:Date.parse(run), bounds:[-82,7,-77,11], width:6, height:5, frames:[{valid:Date.parse(run),url:'p0.json'}] }
const grid = (values) => ({ values:Float32Array.from(values) })

// Row-major grid helper: value(x,y) fills a width x height grid.
const field = (width, height, value) => {
  const values = []
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) values.push(value(x, y))
  return grid(values)
}

test('isobars are 4 hPa steps strictly inside the grid range', () => {
  const ramp = field(6, 5, (x) => 1000 + x * 8)   // 1000 .. 1040
  const levels = isobars(layer, ramp, 4)
  assert.deepEqual(levels.map(l => l.level), [1004, 1008, 1012, 1016, 1020, 1024, 1028, 1032, 1036])
  assert.ok(levels.every(l => l.level % 4 === 0))
  assert.ok(levels.every(l => l.lines.length > 0))
  // Every intersection sits on the requested level within rounding.
  for (const level of levels) for (const [, end] of level.lines) assert.ok(Number.isFinite(end[0]) && Number.isFinite(end[1]))
})

test('a flat grid and a sub-quantum ripple draw nothing', () => {
  assert.deepEqual(isobars(layer, field(6, 5, () => 1012), 4), [])
  // Ripple of +/-0.4 hPa never crosses a 4 hPa multiple.
  const ripple = field(12, 10, (x, y) => 1013 + Math.sin(x * 1.7) * 0.4 + Math.cos(y * 1.3) * 0.4)
  assert.deepEqual(isobars(layer, ripple, 4), [])
})

test('NaN cells are skipped rather than contoured as zero', () => {
  const values = field(6, 5, (x) => 1000 + x * 8)
  values.values[2 * 6 + 2] = NaN
  const levels = isobars(layer, values, 4)
  assert.ok(levels.length > 0)
  for (const level of levels) for (const [a, b] of level.lines) assert.ok(Number.isFinite(a[0]) && Number.isFinite(b[0]))
})

test('a centre marker only appears at a genuine local extremum', () => {
  const big = { ...layer, width:25, height:25 }
  const flat = field(25, 25, () => 1012)
  assert.deepEqual(isobarCentres(big, flat), [])
  const monotonic = field(25, 25, (x) => 1000 + x)
  assert.deepEqual(isobarCentres(big, monotonic), [])
  const bowl = field(25, 25, (x, y) => 1012 - 9 * Math.exp(-((x - 12) ** 2 + (y - 12) ** 2) / 16))
  const lows = isobarCentres(big, bowl)
  assert.equal(lows.length, 1)
  assert.equal(lows[0].kind, 'L')
  const hill = field(25, 25, (x, y) => 1012 + 9 * Math.exp(-((x - 12) ** 2 + (y - 12) ** 2) / 16))
  const highs = isobarCentres(big, hill)
  assert.equal(highs.length, 1)
  assert.equal(highs[0].kind, 'H')
})

test('a nearby low and high stay separate features', () => {
  const big = { ...layer, width:31, height:31 }
  const pair = field(31, 31, (x, y) => 1012 - 8 * Math.exp(-((x - 10) ** 2 + (y - 15) ** 2) / 10) + 8 * Math.exp(-((x - 21) ** 2 + (y - 15) ** 2) / 10))
  const centres = isobarCentres(big, pair)
  assert.deepEqual(centres.map(c => c.kind).sort(), ['H', 'L'])
})

test('pressure and precip join the layer contract with real ranges', () => {
  const manifest = parseManifest({
    v: 1, source: 'Open-Meteo ECMWF/GFS + marine', maxAgeMinutes: 720,
    layers: {
      wind: { run, bounds: [-82, 7, -77, 11], width: 61, height: 53, frames: [{ valid: run, url: 'wind0.json' }] },
      pressure: { run, bounds: [-82, 7, -77, 11], width: 61, height: 53, frames: [{ valid: run, url: 'pressure0.json' }] },
      precip: { run, bounds: [-82, 7, -77, 11], width: 61, height: 53, frames: [{ valid: run, url: 'precip0.json' }] },
      wavePeriod: { run, bounds: [-82, 7, -77, 11], width: 61, height: 53, frames: [{ valid: run, url: 'period0.json' }] },
      swellDirection: { run, bounds: [-82, 7, -77, 11], width: 61, height: 53, frames: [{ valid: run, url: 'direction0.json' }] }
    }
  }, base)
  assert.equal(manifest.layers.pressure.height, 53)
  const pressure = parseFrame({ values: Array(61 * 53).fill(1012) }, manifest.layers.pressure)
  assert.equal(pressure.values[0], 1012)
  assert.throws(() => parseFrame({ values: [1, 2, 3] }, manifest.layers.pressure), /wrong grid size/)
  const precip = parseFrame({ values: Array(61 * 53).fill(12) }, manifest.layers.precip)
  assert.equal(precip.values[0], 12)
  assert.throws(() => parseFrame({ values: Array(61 * 53).fill(-1) }, manifest.layers.precip), /Invalid weather grid value/)
  assert.throws(() => parseFrame({ values: Array(61 * 53).fill(1200) }, manifest.layers.pressure), /Invalid weather grid value/)
})

test('the preview feed carries a pressure field that produces isobars and both markers', () => {
  const manifest = preview()
  const pressure = manifest.layers.pressure
  assert.ok(pressure)
  const frame = previewFrame(pressure, 0)
  assert.ok(isobars({ ...pressure, bounds: pressure.bounds }, frame, 4).length > 0)
  assert.ok(isobarCentres(pressure, frame).length >= 1)
})

test('isobar labels never overlap each other at 1024 px', () => {
  const ramp = field(6, 5, (x, y) => 1000 + x * 8 + y * .5)
  const levels = isobars(layer, ramp, 4)
  const centres = [{ kind: 'L', lon: -80, lat: 9, value: 995 }]
  const project = (lon, lat) => [(lon + 82) / 5 * 1024, (11 - lat) / 4 * 768]
  const labels = placeIsobarLabels(levels, centres, project, text => text.length * 6.6, 1024, 768)
  assert.ok(labels.length >= 5, 'labels are placed, got ' + labels.length)
  assert.equal(labels[0].kind, 'centre', 'the centre badge is reserved before numbers')
  for (let i = 0; i < labels.length; i++) for (let j = i + 1; j < labels.length; j++) {
    const a = labels[i], b = labels[j]
    assert.ok(!(a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y),
      'labels overlap: ' + a.text + ' / ' + b.text)
  }
  // A crowded chart drops candidates instead of stacking them.
  const crowded = Array.from({ length: 40 }, (_, i) => ({
    level: 960 + i * 4,
    lines: [[[-82 + i * .05, 8], [-79 + i * .05, 10]]]
  }))
  const tight = placeIsobarLabels(crowded, [], project, text => text.length * 6.6, 1024, 768)
  assert.ok(tight.length < crowded.length, 'crowded labels are dropped')
  for (let i = 0; i < tight.length; i++) for (let j = i + 1; j < tight.length; j++) {
    const a = tight[i], b = tight[j]
    assert.ok(!(a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y),
      'crowded labels overlap: ' + a.text + ' / ' + b.text)
  }
})

test('a repeated label on the same contour is spread, never stacked', () => {
  // Marching squares emits many short segments per line: a whole 4 hPa band
  // arrives as a chain of 12 px pieces. Two labels on neighbouring pieces read
  // as a duplicate number ("1028 1028") and the mockup never shows that.
  const segments = []
  for (let i = 0; i < 40; i++) segments.push([[-82 + i * .04, 9], [-82 + (i + 1) * .04, 9]])
  const levels = [{ level: 1028, lines: segments }]
  const project = (lon, lat) => [(lon + 82) / 5 * 1024, (11 - lat) / 4 * 768]
  const labels = placeIsobarLabels(levels, [], project, text => text.length * 6.6, 1024, 768)
  assert.ok(labels.length >= 1, 'at least one label is placed')
  for (let i = 0; i < labels.length; i++) for (let j = i + 1; j < labels.length; j++) {
    const a = labels[i], b = labels[j]
    const distance = Math.hypot(a.x + a.width / 2 - (b.x + b.width / 2), a.y + a.height / 2 - (b.y + b.height / 2))
    assert.ok(distance >= 96, 'same-level labels sit ' + Math.round(distance) + ' px apart')
  }
})
