import test from 'node:test'
import assert from 'node:assert/strict'
import { isLandPixel, landMask, maskZoom, paintField } from '../src/weather-field.ts'

const bounds = [-80.2, 9.0, -79.5, 9.6] // Shelter Bay, Panama

/** Chart underlay for the multiply: mid-grey paper by default. */
function paper(width, height, rgb = [128, 128, 128]) {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let i = 0; i < data.length; i += 4) data.set([...rgb, 255], i)
  return { width, height, data }
}

function chart(width, height, paint) {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [r, g, b, a = 255] = paint(x, y)
      data.set([r, g, b, a], 4 * (y * width + x))
    }
  }
  return { width, height, data }
}

test('land is the chart\'s warm earth fill, never its ink or its water', () => {
  // ENC/CHS land fill and the tan land of a raster chart
  assert.equal(isLandPixel(0xf6, 0xf1, 0xe7), true, 'buff land fill')
  assert.equal(isLandPixel(152, 96, 41), true, 'brown land')
  assert.equal(isLandPixel(232, 210, 160), true, 'sand')
  // water: white paper, pale blue depth tint, the fixture chart's teal
  assert.equal(isLandPixel(255, 255, 255), false, 'white paper')
  assert.equal(isLandPixel(214, 231, 240), false, 'pale blue water')
  assert.equal(isLandPixel(34, 170, 187), false, 'teal water')
  // ink is not land: contours and soundings stay tinted-under
  assert.equal(isLandPixel(30, 40, 46), false, 'dark ink')
  assert.equal(isLandPixel(40, 30, 25), false, 'dark brown ink is below the fill band')
  // neutral greys are paper, not land
  assert.equal(isLandPixel(180, 180, 180), false, 'grey')
})

test('the mask marks the land half of the chart and nothing else', () => {
  const image = chart(4, 2, x => x < 2 ? [246, 241, 231] : [255, 255, 255])
  const mask = landMask(image)
  assert.deepEqual([...mask], [255, 255, 0, 0, 255, 255, 0, 0])
})

test('the field texture is water-only and follows the palette stops', () => {
  const width = 4, height = 2
  const mask = Uint8Array.from([255, 255, 0, 0, 255, 255, 0, 0])
  const stops = [0, 10, 20]
  const palette = [[0, 0, 255], [0, 255, 0], [255, 0, 0]]
  const image = paintField({
    width, height, bounds, mask, chart: paper(width, height), stops, palette,
    valueAt: (lon) => {
      // 0 at the west edge, 20 at the east edge
      const t = (lon - bounds[0]) / (bounds[2] - bounds[0])
      return t * 20
    }
  })
  assert.equal(image.width, width)
  assert.equal(image.data[3], 0, 'land pixel is transparent')
  assert.equal(image.data[4 * 6 + 3], 255, 'water pixel is opaque')
  // x=2 of 4 spans t=2/3 -> value 13.3, a third of the way from 10 to 20:
  // green falls 255 -> 170 and red rises 0 -> 85, both multiplied by the
  // grey paper (128/255).
  const o = 4 * 6
  assert.ok(Math.abs(image.data[o] - 85 * 128 / 255) <= 3, 'red is the tint times the chart: ' + image.data[o])
  assert.ok(Math.abs(image.data[o + 1] - 170 * 128 / 255) <= 3, 'green is the tint times the chart: ' + image.data[o + 1])
  assert.equal(image.data[o + 2], 0, 'blue stays at the palette stop')
})

test('the tint is multiplied into the chart, not alpha-blended over it', () => {
  // White tint on grey paper leaves the paper; a half-strength stop halves it.
  const white = paintField({
    width: 1, height: 1, bounds, mask: null, chart: paper(1, 1, [200, 100, 50]),
    stops: [0, 10], palette: [[255, 255, 255], [255, 255, 255]], valueAt: () => 0
  })
  assert.deepEqual([...white.data], [200, 100, 50, 255], 'a white tint is the identity')
  const half = paintField({
    width: 1, height: 1, bounds, mask: null, chart: paper(1, 1, [200, 100, 50]),
    stops: [0, 10], palette: [[128, 128, 128], [128, 128, 128]], valueAt: () => 0
  })
  assert.deepEqual([...half.data], [100, 50, 25, 255], 'a mid tint halves the chart')
})

test('no data is transparent, not a zero-reading tint', () => {
  const image = paintField({
    width: 2, height: 1, bounds, mask: null, chart: paper(2, 1), stops: [0, 10], palette: [[0, 0, 255], [255, 0, 0]],
    valueAt: () => null
  })
  assert.equal(image.data[3], 0)
  assert.equal(image.data[7], 0)
})

test('the radar floor stays transparent below its first stop', () => {
  const image = paintField({
    width: 2, height: 1, bounds, mask: null, chart: paper(2, 1), stops: [5, 15, 25], palette: [[1, 1, 1], [2, 2, 2], [3, 3, 3]],
    valueAt: () => 2, floor: 5
  })
  assert.deepEqual([...image.data], [0, 0, 0, 0, 0, 0, 0, 0])
})

test('the mask tile zoom follows the field resolution and stays inside the source', () => {
  const tiles = { url: () => '', min: 4, max: 16 }
  const z = maskZoom(bounds, 512, tiles)
  // ~0.7 degrees over 512 px is about z9; the point is that it is derived, sane
  assert.ok(z >= 8 && z <= 11, 'tile zoom ' + z)
  assert.equal(maskZoom(bounds, 512, { ...tiles, min: 4, max: 5 }), 5)
  assert.equal(maskZoom([-180, -80, 180, 80], 256, tiles), 4, 'a world view clamps to the source min')
})
