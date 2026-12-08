// Use extracted npm packages. Example: node tests/upgrade-proof.mjs OLD/public NEW/public
import { chromium, webkit } from 'playwright'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { resolve, extname } from 'node:path'

const [previous, candidate] = process.argv.slice(2).map(dir => resolve(dir))
assert(previous && candidate, 'Supply the two extracted public/ directories.')
const scope = '/paloma-dashboard/'
const previewScope = '/paloma-dashboard-1.2.0/';
const tilePath = '/signalk/chart-tiles/local-fixture/4/2/3.png?g=1'
const types = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.html': 'text/html',
  '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' }

for (const engine of [chromium, webkit].filter(e => !process.env.PALOMA_UPGRADE_ENGINE || e.name() === process.env.PALOMA_UPGRADE_ENGINE)) {
  const profile = await mkdtemp(resolve(tmpdir(), 'paloma-upgrade-'))
  let context = await engine.launchPersistentContext(profile, { headless: true })
  context.setDefaultTimeout(45000)
  let directory = previous
  let disconnected = false
  let tile
  let hits = 0
  const server = createServer(async (req, res) => {
    if (disconnected) { req.socket.destroy(); return }
    if (req.url === tilePath) {
      hits++
      res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'no-store' }).end(tile)
      return
    }
    const pathname = new URL(req.url, 'http://localhost').pathname
    const mount = [scope, previewScope].find(prefix => pathname.startsWith(prefix))
    if (mount) {
      const name = pathname.slice(mount.length) || 'index.html'
      try {
        const data = await readFile(resolve(mount === previewScope ? candidate : directory, name))
        res.writeHead(200, { 'Content-Type': types[extname(name)] || 'application/octet-stream',
          'Cache-Control': 'no-store' }).end(data)
        return
      } catch { /* Missing fixture paths return a genuine 404. */ }
    }
    res.writeHead(404).end()
  })
  try {
    await new Promise(done => server.listen(0, '127.0.0.1', done))
    const url = 'http://127.0.0.1:' + server.address().port + scope
    console.log(engine.name(), 'checking the installed 1.1 on the original mount')
    const old = await context.newPage()
    await old.goto(url)
    await old.waitForFunction(() => navigator.serviceWorker.controller && window.BoatProfile)
    const png = await old.evaluate(() => {
      const c = document.createElement('canvas')
      c.width = c.height = 4
      c.getContext('2d').fillRect(0, 0, 4, 4)
      return c.toDataURL().split(',')[1]
    })
    tile = Buffer.from(png, 'base64')
    assert.equal(await old.evaluate(async path => (await fetch(path)).status, tilePath), 200)
    assert.equal(hits, 1)
    assert.equal(await old.evaluate(async path =>
      Boolean(await (await caches.open('aw-shared-tiles-v1')).match(path)), tilePath), true)
    const previewURL = new URL(previewScope, url).href
    console.log(engine.name(), 'checking independent preview storage')
    const preview = await context.newPage()
    await preview.goto(previewURL)
    await preview.waitForFunction(() => navigator.serviceWorker.controller && window.BoatProfile)
    assert.deepEqual(await preview.evaluate(async () => {
      const namespace = 'paloma-dashboard:' + new URL('.', location.href).href + '|'
      return [(await caches.keys()).some(k => k.startsWith(namespace + 'shell:')),
        await caches.has(namespace + 'tiles:v1') && Boolean(await (await caches.open(namespace + 'tiles:v1')).match('/signalk/chart-tiles/local-fixture/4/2/3.png?g=1')),
        await caches.has('aw-shared-shell-v2')]
    }), [true, false, true])
    console.log(engine.name(), 'updating the original mount')
    directory = candidate
    const previousController = await old.evaluateHandle(() => navigator.serviceWorker.controller)
    await old.evaluate(async () => { await (await navigator.serviceWorker.ready).update() })
    await old.waitForFunction(previous => {
      const current = navigator.serviceWorker.controller
      return current && current !== previous && current.state === 'activated'
    }, previousController, { timeout: 30_000 })
    await previousController.dispose()
    await old.reload()
    await old.waitForFunction(() => !!window.PalomaStream)
    await old.waitForFunction(async () => {
      const registration = await navigator.serviceWorker.getRegistration()
      const prefix = 'paloma-dashboard:' + new URL('.', location.href).href + '|shell:'
      const name = (await caches.keys()).find(key => key.startsWith(prefix))
      if (!name) return false
      const shell = await caches.open(name)
      const required = ['index.html', 'boat.default.json', 'app.js', 'build/dashboard.js', 'build/main.css', 'build/maplibre-gl-worker.mjs']
      const complete = await Promise.all(required.map(file => shell.match(new URL(file, location.href))))
      return Boolean(complete.every(Boolean) && registration?.active?.state === 'activated' &&
        !registration.installing && !registration.waiting && navigator.serviceWorker.controller)
    }, null, { timeout: 30_000 })
    assert.deepEqual(await old.evaluate(async path => {
      const prefix = 'paloma-dashboard:' + new URL('.', location.href).href + '|'
      const key = new URL('app.js', location.href)
      return [Boolean(await caches.match(path, {cacheName:prefix + 'tiles:v1'})),
        Boolean(await caches.match(key, {cacheName:'aw-shared-shell-v2'}))]
    }, tilePath), [true, true])
    await context.close()
    console.log(engine.name(), 'restarting offline')
    disconnected = true
    context = await engine.launchPersistentContext(profile, { headless: true })
    context.setDefaultTimeout(45000)
    const page = await context.newPage()
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(url, { waitUntil: 'domcontentloaded' })
    await page.waitForFunction(() => window.BoatProfile && window.PalomaStream, null, { timeout: 12000 }).catch(async error => {
      const report = await page.evaluate(async () => ({
        url: location.href, alert: document.querySelector('[role=alert]')?.textContent,
        controller: navigator.serviceWorker?.controller?.scriptURL,
        caches: await caches.keys(),
        shells: (await caches.keys()).filter(k => k.includes('|shell:'))
      }))
      throw new Error(engine.name() + ': ' + JSON.stringify({ report, errors }), { cause: error })
    })
    assert.deepEqual(await page.evaluate(async p => Array.from(new Uint8Array(await (await fetch(p)).arrayBuffer())), tilePath), [...tile])
    assert.equal(hits, 1)
    const side = await context.newPage()
    await side.goto(previewURL)
    await side.waitForFunction(() => navigator.serviceWorker.controller && window.BoatProfile && window.PalomaStream)
    assert.equal(await side.evaluate(async path => (await fetch(path)).status, tilePath), 503)
    assert.deepEqual(errors, [])
    console.log(engine.name(), 'restarted offline and opened the new shell with a tile retained from the previous release')
  } finally {
    await context.close()
    await rm(profile, { recursive: true, force: true })
    server.closeAllConnections()
    await new Promise(done => server.close(done))
  }
}
