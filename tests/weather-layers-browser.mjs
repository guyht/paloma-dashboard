// Layer sheet proof, against the built dashboard and a fixture feed: grouped
// tiles with real palettes, unavailable layers with a reason, one field at a
// time in under a second, overlays independent of the field, and the choice
// remembered per helm mode across a reload.
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { chromium } from 'playwright'
import { PNG } from 'pngjs'

const root = process.env.PALOMA_PUBLIC_DIR || fileURLToPath(new URL('../public/', import.meta.url))
const mount = '/paloma-dashboard/'
const position = { latitude: 9.38641, longitude: -79.95214 }
const chartId = 'fixture-chart'
const WATER = [104, 176, 194]
const LAND = [206, 184, 138]
const run = '2026-12-01T12:00:00Z'
const next = '2026-12-01T15:00:00Z'
const bounds = [-100, -5, -48, 29]

function tile(z, x, y) {
  const world = 2 ** z
  const image = new PNG({ width: 256, height: 256 })
  for (let row = 0; row < 256; row++) {
    const lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * (y + row / 256) / world))) * 180 / Math.PI
    const color = lat > position.latitude + 0.0004 ? LAND : WATER
    for (let col = 0; col < 256; col++) image.data.set([...color, 255], 4 * (row * 256 + col))
  }
  return PNG.sync.write(image)
}

// Two frames per layer, real ranges from the feed contract.
const frames = [{ valid: run, url: '0.json' }, { valid: next, url: '1.json' }]
const layer = id => ({ run, bounds, width: 2, height: 2,
  frames: [{ valid: run, url: id + '/0.json' }, { valid: next, url: id + '/1.json' }] })
const grids = {
  wind: { values: [-4, -4, -4, -4], north: [4, 4, 4, 4] },
  gust: { values: [12, 12, 12, 12], north: [0, 0, 0, 0] },
  swell: { values: [1.2, 1.2, 1.2, 1.2], north: [0, 0, 0, 0] },
  wave: { values: [1, 2, 1, 2], north: [0, 0, 0, 0] },
  current: { values: [0.5, 0.5, 0.5, 0.5], north: [0.5, 0.5, 0.5, 0.5] },
  pressure: { values: [1008, 1012, 1016, 1020], north: [0, 0, 0, 0] },
  precip: { values: [0, 1, 2, 3], north: [0, 0, 0, 0] }
}

async function setup(t, { viewport = { width: 1024, height: 768 }, hasTouch = false } = {}) {
  const profile = JSON.parse(await fs.readFile(path.join(root, 'boat.default.json')))
  profile.items.depth.enabled = true
  const errors = [], tiles = new Map()
  const catalogue = { [chartId]: {
    name: 'Fixture chart', format: 'png', scheme: 'xyz', minzoom: 0, maxzoom: 20,
    url: '/signalk/chart-tiles/' + chartId + '/{z}/{x}/{y}.png?v=1'
  } }
  const json = (res, value) => res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(value))
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost'), p = url.pathname
    if (req.method !== 'GET') return res.writeHead(405).end()
    if (p === '/weather/manifest.json') return json(res, {
      v: 1, source: 'Layer sheet proof', maxAgeMinutes: 180,
      layers: Object.fromEntries(Object.keys(grids).map(id => [id, layer(id)]))
    })
    const frame = p.match(/^\/weather\/(\w+)\/(\d)\.json$/)
    if (frame) {
      const values = grids[frame[1]]
      if (!values) return res.writeHead(404).end()
      const scaled = frame[2] === '1' ? values.values.map(v => v) : values.values
      return json(res, { values: scaled, ...(values.north ? { north: values.north } : {}) })
    }
    if (p === '/signalk/v2/api/resources/charts') return json(res, catalogue)
    if (p === '/signalk/v1/api/vessels/self') {
      const reading = value => ({ value, timestamp: new Date().toISOString(), $source: 'fixture.gps' })
      return json(res, { name: 'Fixture vessel', navigation: { position: reading(position), headingTrue: reading(0.5) },
        design: { draft: reading({ current: 1.5 }), bowAnchorRollerHeight: reading(0.7) },
        environment: { depth: { belowKeel: reading(48) } } })
    }
    const match = p.match(/^\/signalk\/chart-tiles\/([^/]+)\/(\d+)\/(\d+)\/(\d+)\.png$/)
    if (match && match[1] === chartId && url.search === '?v=1') {
      if (!tiles.has(p)) tiles.set(p, tile(+match[2], +match[3], +match[4]))
      return res.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'no-store' }).end(tiles.get(p))
    }
    if (p === mount + 'boat.json') return json(res, profile)
    if (p.startsWith(mount)) {
      const relative = p.slice(mount.length) || 'index.html'
      const mime = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css',
        '.svg': 'image/svg+xml', '.json': 'application/json', '.webmanifest': 'application/manifest+json' }
      try {
        const bytes = await fs.readFile(path.join(root, relative))
        return res.writeHead(200, { 'content-type': mime[path.extname(relative)] || 'application/octet-stream' }).end(bytes)
      } catch { /* 404 below */ }
    }
    return res.writeHead(404).end()
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => { server.closeAllConnections(); return new Promise(resolve => server.close(resolve)) })
  const origin = 'http://127.0.0.1:' + server.address().port
  const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'] })
  t.after(() => browser.close())
  const context = await browser.newContext({ viewport, hasTouch })
  await context.route(/^https?:/, route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort())
  await context.routeWebSocket('**/*', ws => {
    if (new URL(ws.url()).host !== new URL(origin).host) return ws.close()
    const self = 'vessels.urn:mrn:signalk:uuid:fixture'
    let feed
    ws.onMessage(message => {
      if (feed || JSON.parse(String(message)).context !== 'vessels.self') return
      ws.send(JSON.stringify({ self }))
      const publish = () => ws.send(JSON.stringify({ context: self, updates: [{
        timestamp: new Date().toISOString(), $source: 'fixture.gps',
        values: [{ path: 'navigation.position', value: position }, { path: 'navigation.headingTrue', value: 0.5 }]
      }] }))
      publish()
      feed = setInterval(publish, 2000)
      feed.unref()
      ws.onClose(() => clearInterval(feed))
    })
  })
  await context.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function(type, ...options) {
      if (!String(type).includes('webgl')) return original.call(this, type, ...options)
      return original.call(this, type, { ...options[0], failIfMajorPerformanceCaveat: false })
    }
  })
  context.on('page', page => page.on('pageerror', e => errors.push(e.message)))
  t.after(() => assert.deepEqual(errors, []))
  const page = await context.newPage()
  return { page, origin }
}

async function openWeather(page, origin) {
  if (page.url() !== origin + mount) await page.goto(origin + mount, { waitUntil: 'domcontentloaded' })
  await page.locator('#gaugeBtn').click()
  await page.waitForSelector('#primaryRaster[data-renderer="maplibre"][data-coverage="complete"]')
  await page.evaluate(() => window.PalomaWeather.open())
  await page.waitForSelector('#chartWeatherDrawer')
  await page.evaluate(() => window.PalomaWeather.configure({ manifestUrl: '/weather/manifest.json' }))
  await page.waitForSelector('#chartWeatherDrawer[data-frame="2026-12-01T12:00:00.000Z"]')
  await page.waitForSelector('#chartWeatherDrawer[data-clip="water"]')
}

async function openChart(page, { touch = false } = {}) {
  // The tap-path tests must not lose their first tap to a not-yet-bound
  // listener: wait for the app module, then for the chart to finish covering.
  await page.waitForFunction(() => window.PalomaWeather, null, { timeout: 60000 })
  if (touch) await page.locator('#gaugeBtn').tap()
  else await page.locator('#gaugeBtn').click()
  await page.waitForFunction(() => document.querySelector('#primaryRaster')?.dataset.coverage === 'complete', null, { timeout: 60000 })
}

test('layer sheet: grouped tiles, honest badges, one field at a time, independent overlays, per-mode memory', async t => {
  const { page, origin } = await setup(t)
  await openWeather(page, origin)
  await page.locator('#weatherLayersBtn').click()
  await page.waitForSelector('#weatherLayerSheet:not([hidden])')
  if (process.env.PALOMA_LAYER_SHEET_DIR) await page.screenshot({ path: path.join(process.env.PALOMA_LAYER_SHEET_DIR, 'sheet-1024.png'), animations: 'disabled' })

  // Structure: the sheet is three groups holding every layer, and no chip row
  // survives beside it.
  const groups = await page.locator('#weatherLayerSheet .weather-sheet-group h3').allTextContents()
  assert.deepEqual(groups, ['Wind & air', 'Sea', 'Sky'])
  assert.equal(await page.locator('#weatherLayerSheet .weather-tile').count(), 13)
  assert.equal(await page.locator('.weather-categories').count(), 0, 'the old chip row is gone')

  // Unavailable layers stay visible, disabled, and say why in visible text.
  for (const id of ['radar', 'lightning']) {
    const tile = page.locator('#weatherLayerSheet .weather-tile[data-layer="' + id + '"]')
    assert.equal(await tile.isDisabled(), true, id + ' is disabled')
    assert.equal(await tile.getAttribute('data-available'), 'false')
    assert.equal(await tile.locator('.weather-tile-sub').textContent(), 'Not in this feed')
    assert.equal(await tile.locator('.weather-tile-badge').textContent(), 'NO FEED')
  }
  // An available tile carries the real palette scale as its strip.
  const strip = await page.locator('#weatherLayerSheet .weather-tile[data-layer="wind"] .weather-tile-swatch').evaluate(el => getComputedStyle(el).backgroundImage)
  assert.match(strip, /linear-gradient/)
  assert.match(strip, /32, 91, 121/)

  // One field at a time, and the switch lands inside a second. Anchor (the
  // default helm mode) opens on swell, the mode's default field.
  const before = await page.evaluate(() => ({ layer: window.PalomaWeather.field().layer, texture: window.PalomaWeather.texture() }))
  assert.equal(before.layer, 'swell', 'anchor mode opens on swell')
  const tileState = await page.evaluate(() => {
    const el = document.querySelector('#weatherLayerSheet .weather-tile[data-layer="gust"]')
    return { exists: Boolean(el), disabled: el?.disabled, avail: el?.dataset.available }
  })
  const timing = await page.evaluate(async () => {
    const started = performance.now()
    document.querySelector('#weatherLayerSheet .weather-tile[data-layer="gust"]').click()
    let state = window.PalomaWeather.field()
    for (;;) {
      state = window.PalomaWeather.field()
      if (state.layer === 'gust' && state.clip === 'water' && window.PalomaWeather.texture()) break
      await new Promise(r => setTimeout(r, 20))
      if (performance.now() - started > 3000) break
    }
    return { elapsed: performance.now() - started, state, note: document.querySelector('.weather-viewport')?.textContent }
  })
  const elapsed = timing.elapsed
  assert.ok(elapsed <= 1000, 'selecting a layer changed the field in ' + Math.round(elapsed) + ' ms: ' + JSON.stringify(timing) + ' tile=' + JSON.stringify(tileState))
  const after = await page.evaluate(() => ({ layer: window.PalomaWeather.field().layer, texture: window.PalomaWeather.texture() }))
  assert.equal(after.layer, 'gust')
  assert.notEqual(after.texture, before.texture, 'the drawn field actually changed')
  assert.equal(await page.locator('#weatherLayerSheet .weather-tile.on').count(), 1, 'exactly one tile is on')
  assert.equal(await page.locator('.weather-tile[data-layer="gust"]').getAttribute('aria-pressed'), 'true')
  assert.equal(await page.locator('#weatherLayersBtn').textContent().then(t => t.includes('Gusts')), true)

  // The pointer is still resting on the tile just picked, so the hover style
  // must not outrank the selected fill: `.weather-tile:hover:not(:disabled)`
  // alone is more specific than `.weather-tile.on` and painted the chosen tile
  // dark-on-dark the moment it was clicked.
  const gustTile = page.locator('#weatherLayerSheet .weather-tile[data-layer="gust"]')
  await gustTile.hover()
  const hoveredFill = await gustTile.evaluate(el => getComputedStyle(el).backgroundColor)
  assert.equal(hoveredFill, 'rgba(255, 255, 255, 0.95)',
    'the hovered selected tile keeps the selected fill, not the hover wash')

  // Overlays are independent of the field: toggling them neither changes the
  // field nor rebakes its texture.
  const fieldBefore = await page.evaluate(() => ({ layer: window.PalomaWeather.field().layer, texture: window.PalomaWeather.texture() }))
  await page.locator('#weatherLayerSheet .weather-ov[data-overlay="arrows"]').click()
  await page.waitForFunction(() => window.PalomaWeather.field().overlays.arrows === false)
  await page.locator('#weatherLayerSheet .weather-ov[data-overlay="route"]').click()
  await page.waitForFunction(() => window.PalomaWeather.field().overlays.route === false)
  const fieldAfter = await page.evaluate(() => ({ layer: window.PalomaWeather.field().layer, texture: window.PalomaWeather.texture() }))
  assert.equal(fieldAfter.layer, 'gust', 'overlays do not change the field')
  assert.equal(fieldAfter.texture, fieldBefore.texture, 'overlay toggles never rebake the field')
  assert.deepEqual(await page.evaluate(() => window.PalomaWeatherOverlays()), { route: false, waypoints: true, ais: true },
    'the chart overlay state follows the switch')
  // And a field change leaves the overlay switches alone.
  await page.locator('#weatherLayerSheet .weather-tile[data-layer="wave"]').click()
  await page.waitForFunction(() => window.PalomaWeather.field().layer === 'wave')
  const overlays = await page.evaluate(() => window.PalomaWeather.field().overlays)
  assert.equal(overlays.route, false)
  assert.equal(overlays.arrows, false)
  await page.locator('#weatherLayerSheet .weather-ov[data-overlay="arrows"]').click()
  await page.locator('#weatherLayerSheet .weather-ov[data-overlay="route"]').click()
  await page.waitForFunction(() => window.PalomaWeather.field().overlays.route === true)

  // Per-mode memory: anchor defaults to swell, underway (sail) to wind.
  await page.locator('#weatherLayerSheet .weather-tile[data-layer="swell"]').click()
  await page.waitForFunction(() => window.PalomaWeather.field().layer === 'swell')
  assert.equal(await page.evaluate(() => localStorage.getItem('paloma-weather-field:anchor')), 'swell')
  await page.evaluate(() => document.getElementById('modeBtn').click())
  await page.waitForFunction(() => window.PalomaWeather.field().mode === 'sail')
  await page.waitForFunction(() => window.PalomaWeather.field().layer === 'wind')
  await page.locator('#weatherLayerSheet .weather-tile[data-layer="gust"]').click()
  await page.waitForFunction(() => window.PalomaWeather.field().layer === 'gust')
  assert.equal(await page.evaluate(() => localStorage.getItem('paloma-weather-field:sail')), 'gust')

  // Back to anchor: the anchor choice comes back, not the sail one.
  await page.evaluate(() => document.getElementById('modeBtn').click())
  await page.waitForFunction(() => window.PalomaWeather.field().mode === 'anchor')
  await page.waitForFunction(() => window.PalomaWeather.field().layer === 'swell')

  // A reload keeps both modes' choices.
  await page.reload({ waitUntil: 'domcontentloaded' })
  await openWeather(page, origin)
  const restored = await page.evaluate(() => window.PalomaWeather.field())
  assert.equal(restored.mode, 'anchor')
  assert.equal(restored.layer, 'swell', 'anchor still shows swell after a reload')
  await page.locator('#weatherLayersBtn').click()
  await page.waitForSelector('#weatherLayerSheet:not([hidden])')
  await page.evaluate(() => document.getElementById('modeBtn').click())
  await page.waitForFunction(() => window.PalomaWeather.field().mode === 'sail')
  await page.waitForFunction(() => window.PalomaWeather.field().layer === 'gust')
})

test('layer sheet on the phone: one column, every tile a thumb target, reasons visible', async t => {
  const { page, origin } = await setup(t, { viewport: { width: 390, height: 844 }, hasTouch: true })
  await openWeather(page, origin)
  await page.locator('#weatherLayersBtn').click()
  await page.waitForSelector('#weatherLayerSheet:not([hidden])')
  const columns = await page.locator('#weatherLayerSheet .weather-sheet-group').evaluateAll(nodes => nodes.map(node => Math.round(node.getBoundingClientRect().x)))
  assert.equal(new Set(columns).size, 1, 'groups stack in one column on the phone: ' + columns.join(','))
  const tiles = await page.locator('#weatherLayerSheet .weather-tile').evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect().height))
  assert.ok(tiles.every(height => height >= 44), 'every tile is a 44 px target: ' + tiles.join(','))
  const switches = await page.locator('#weatherLayerSheet .weather-ov').evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect().height))
  assert.ok(switches.every(height => height >= 44), 'every overlay switch is a 44 px target: ' + switches.join(','))
  // The sheet is scrollable rather than clipped, and nothing paints over it.
  const sheet = await page.locator('#weatherLayerSheet').boundingBox()
  assert.ok(sheet.height <= 844 - 8, 'the sheet fits the viewport: ' + sheet.height)
  assert.equal(await page.evaluate(() => {
    const sheet = document.querySelector('#weatherLayerSheet')
    const box = sheet.getBoundingClientRect()
    return sheet.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2))
  }), true, 'the sheet is on top, not cut off behind the anchor panel')
  const done = await page.locator('#weatherLayerSheet .weather-sheet-done').boundingBox()
  assert.ok(done.y + done.height <= 844, 'the Done button is on screen: ' + JSON.stringify(done))
  if (process.env.PALOMA_LAYER_SHEET_DIR) await page.screenshot({ path: path.join(process.env.PALOMA_LAYER_SHEET_DIR, 'sheet-phone.png') })
})

// WX-5b: the field sheet must be reachable in two taps from the chart on the
// phone. The chart bar has no room for another icon at 390 px, so the Tools
// palette carries a `Field · <field>` tool that opens the drawer with the sheet
// already up. Tools → Weather → Layers was three taps where the spec allows two.
for (const viewport of [{ width: 390, height: 844 }, { width: 844, height: 390 }]) {
  test('phone field sheet: two taps from the chart at ' + viewport.width + '×' + viewport.height, async t => {
    const { page, origin } = await setup(t, { viewport, hasTouch: true })
    await page.goto(origin + mount, { waitUntil: 'domcontentloaded' })
    await openChart(page, { touch: true })
    await page.evaluate(() => window.PalomaWeather.configure({ manifestUrl: '/weather/manifest.json' }))
    assert.equal(await page.locator('#chartWeatherDrawer').isHidden(), true, 'the weather drawer starts closed')
    // Count real taps on buttons from the chart surface; no evaluate shortcuts.
    await page.evaluate(() => {
      window.__taps = []
      document.addEventListener('click', event => {
        const button = event.target.closest('button')
        if (button) window.__taps.push(button.id || button.className)
      }, true)
    })

    // Tap 1 opens the Tools palette; tap 2 is the Field tool itself.
    await page.locator('#mobileChartToolsBtn').tap()
    await page.waitForSelector('#mobileChartTools:not([hidden])')
    const fieldTool = page.locator('#mobileFieldBtn')
    assert.equal(await fieldTool.isVisible(), true, 'the palette carries a field tool')
    assert.match((await fieldTool.textContent()).trim(), /^Field · /, 'the tool reads Field · <field>, never Layers')

    // Only one visible control is called Layers on this screen, and it is the
    // chart-source picker, not the field sheet.
    const layersNames = await page.evaluate(() => [...document.querySelectorAll('#mobileChartTools .tbtn, #chartToolsBtn, #weatherLayersBtn')]
      .filter(el => el.offsetParent !== null && el.getClientRects().length)
      .map(el => ({ id: el.id, text: el.textContent.trim() })))
    assert.equal(layersNames.filter(name => /^Layers\b/.test(name.text)).length, 1, 'one Layers control: ' + JSON.stringify(layersNames))
    assert.equal(layersNames.find(name => /^Layers\b/.test(name.text)).id, 'chartToolsBtn', 'Layers still means the chart layers: ' + JSON.stringify(layersNames))

    await fieldTool.tap()
    await page.waitForSelector('#weatherLayerSheet:not([hidden])')
    await page.waitForSelector('#chartWeatherDrawer')
    const taps = await page.evaluate(() => window.__taps.slice())
    assert.deepEqual(taps, ['mobileChartToolsBtn', 'mobileFieldBtn'], 'two taps, chart → sheet: ' + JSON.stringify(taps))
    // The sheet is the real one, from this entry point, in one field at a time.
    assert.equal(await page.locator('#weatherLayerSheet .weather-tile').count(), 13)
    assert.equal(await page.locator('#weatherLayerSheet .weather-tile.on').count(), 1, 'one field at a time')
    const box = await page.locator('#weatherLayerSheet').boundingBox()
    assert.ok(box.y >= 0 && box.y + box.height <= viewport.height + 1, 'the sheet is on screen: ' + JSON.stringify(box))
    // The drawer's own button names the field, not the layers.
    assert.match((await page.locator('#weatherLayersBtn').textContent()).trim(), /^Field · /, 'the drawer button is Field · <field>')
    // And the opacity row no longer repeats "Field" inside the same drawer.
    assert.equal((await page.locator('.weather-field label').first().textContent()).trim(), 'Opacity')
  })
}

test('helm field sheet: still two taps, now on a control named Field', async t => {
  const { page, origin } = await setup(t)
  await page.goto(origin + mount, { waitUntil: 'domcontentloaded' })
  await openChart(page)
  await page.evaluate(() => window.PalomaWeather.configure({ manifestUrl: '/weather/manifest.json' }))
  assert.equal(await page.locator('#chartWeatherDrawer').isHidden(), true, 'the weather drawer starts closed')
  await page.evaluate(() => {
    window.__taps = []
    document.addEventListener('click', event => {
      const button = event.target.closest('button')
      if (button) window.__taps.push(button.id || button.className)
    }, true)
  })
  // From the chart bar: Weather → Field, the same two taps as Weather → Layers
  // before the rename.
  await page.locator('#chartWeatherBtn').click()
  await page.waitForSelector('#chartWeatherDrawer')
  await page.locator('#weatherLayersBtn').click()
  await page.waitForSelector('#weatherLayerSheet:not([hidden])')
  assert.deepEqual(await page.evaluate(() => window.__taps.slice()), ['chartWeatherBtn', 'weatherLayersBtn'])
})
