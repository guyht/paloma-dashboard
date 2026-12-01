// Exercise the installed webapp through its ordinary UI, HTTP API and WebSocket.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { chromium, webkit } from 'playwright';
import { PNG } from 'pngjs';

const root = process.env.PALOMA_PUBLIC_DIR || fileURLToPath(new URL('../public/', import.meta.url));
const mount = '/paloma-dashboard/';
const position = { latitude: 9.38641, longitude: -79.95214 };
const sounder = 'fixture.sounder';
const depthPath = 'environment.depth.fixtureBelowKeel';
const chartIds = ['navionics-sonar', 'satellite-esri-world-imagery-online'];
const water = [[34, 170, 187], [152, 96, 41]];
const northSouth = [229, 22, 211], eastWest = [246, 208, 16];

function tile(z, x, y, source) {
  const size = 256 * 2 ** z;
  const radians = position.latitude * Math.PI / 180;
  const fixX = (position.longitude + 180) / 360 * size - 256 * x;
  const fixY = (1 - Math.asinh(Math.tan(radians)) / Math.PI) / 2 * size - 256 * y;
  const image = new PNG({ width: 256, height: 256 });
  for (let row = 0; row < 256; row++) {
    for (let col = 0; col < 256; col++) {
      const color = Math.abs(col + 0.5 - fixX) < 3 ? northSouth :
        Math.abs(row + 0.5 - fixY) < 3 ? eastWest : water[source];
      image.data.set([...color, 255], 4 * (row * 256 + col));
    }
  }
  return PNG.sync.write(image);
}

async function setup(t, { webgl = true, depthEnabled = true } = {}) {
  const profile = JSON.parse(await fs.readFile(path.join(root, 'boat.json')));
  profile.items.depth.enabled = depthEnabled;
  profile.items.depth.signals.depth = { path: depthPath, source: sounder };
  const attemptedWrites = [], errors = [], tiles = new Map();
  const catalogue = Object.fromEntries(chartIds.map((id, i) => [id, {
    name: ['Fixture soundings', 'Fixture satellite'][i], format: 'png', scheme: i ? 'tms' : 'xyz',
    url: '/signalk/chart-tiles/' + id + '/{z}/{x}/{y}.png?v=1', minzoom: 0, maxzoom: 20,
  }]));
  catalogue.outside = { ...catalogue[chartIds[0]], name: 'Outside coverage', bounds: [0, 0, 1, 1] };
  catalogue.failure = { ...catalogue[chartIds[0]], name: 'Missing tiles', url: '/unavailable/{z}/{x}/{y}.png' };
  let online = true, selectedDepth = null;
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost'), p = url.pathname;
    const json = value => res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(value));
    if (!online) return res.writeHead(503).end();
    if (req.method !== 'GET') {
      attemptedWrites.push([req.method, p]);
      return res.writeHead(405).end();
    }
    if (p === '/signalk/v2/api/resources/charts') return json(catalogue);
    if (p === '/signalk/v1/api/vessels/self') {
      const reading = (value, source = 'fixture.gps') => ({ value, timestamp: new Date().toISOString(), $source: source });
      const depth = reading(99, 'fixture.other');
      if (selectedDepth !== null) depth.values = { [sounder]: reading(selectedDepth, sounder) };
      return json({ name: 'Fixture vessel', navigation: { position: reading(position), headingTrue: reading(0.5) },
        design: { draft: reading({ current: 1.5 }), bowAnchorRollerHeight: reading(0.7) },
        environment: { depth: { belowKeel: reading(48), fixtureBelowKeel: depth } } });
    }
    const match = p.match(/^\/signalk\/chart-tiles\/([^/]+)\/(\d+)\/(\d+)\/(\d+)\.png$/);
    if (match && chartIds.includes(match[1]) && url.search === '?v=1') {
      const [, id, z, x, y] = match;
      if (!tiles.has(p)) tiles.set(p, tile(+z, +x, id === chartIds[1] ? 2 ** z - 1 - y : +y, chartIds.indexOf(id)));
      return res.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'no-store' }).end(tiles.get(p));
    }
    if (p === mount + 'boat.json') return json(profile);
    if (p.startsWith(mount)) {
      const relative = p.slice(mount.length) || 'index.html';
      const mime = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml',
        '.json': 'application/json', '.webmanifest': 'application/manifest+json' };
      try {
        const bytes = await fs.readFile(path.join(root, relative));
        return res.writeHead(200, { 'content-type': mime[path.extname(relative)] || 'application/octet-stream' }).end(bytes);
      } catch { /* Missing files return 404. */ }
    }
    return res.writeHead(404).end();
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { server.closeAllConnections(); return new Promise(resolve => server.close(resolve)); });
  const origin = 'http://127.0.0.1:' + server.address().port;
  const engine = process.env.PALOMA_BROWSER || 'chromium';
  assert.ok(['chromium', 'webkit'].includes(engine), 'supported browser engine');
  const browser = engine === 'webkit' ? await webkit.launch() : await chromium.launch({ args: ['--enable-unsafe-swiftshader', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'] });
  t.after(() => browser.close());
  const context = await browser.newContext({ viewport: { width: 1200, height: 820 } });
  await context.route(/^https?:/, route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  let socket;
  await context.routeWebSocket('**/*', ws => {
    if (!online || new URL(ws.url()).host !== new URL(origin).host) return ws.close();
    socket = ws;
    const self = 'vessels.urn:mrn:signalk:uuid:fixture';
    let feed;
    ws.onMessage(message => {
      if (feed || JSON.parse(String(message)).context !== 'vessels.self') return;
      ws.send(JSON.stringify({ self }));
      const publishFix = () => ws.send(JSON.stringify({ context: self, updates: [{
        timestamp: new Date().toISOString(), $source: 'fixture.gps', values: [
          { path: 'navigation.position', value: position }, { path: 'navigation.headingTrue', value: 0.5 },
        ],
      }] }));
      publishFix();
      feed = setInterval(publishFix, 2000);
      feed.unref();
      ws.onClose(() => clearInterval(feed));
    });
  });
  // Headless Chromium uses SwiftShader. Exercise the real MapLibre shader pipeline
  // even when that software driver is flagged as slow, and test fallback separately.
  await context.addInitScript(allowWebGL => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function(type, ...options) {
      if (!type.includes('webgl')) return original.call(this, type, ...options);
      return allowWebGL ? original.call(this, type, { ...options[0], failIfMajorPerformanceCaveat: false }) : null;
    };
  }, webgl);
  context.on('page', page => page.on('pageerror', e => errors.push(e.message)));
  const open = async () => {
    const page = await context.newPage();
    await page.goto(origin + mount, { waitUntil: 'domcontentloaded' });
    return page;
  };
  t.after(() => { assert.deepEqual(attemptedWrites, []); assert.deepEqual(errors, []); });
  return { page: await open(), open, context,
    offline() { online = false; return context.setOffline(true); },
    delta(value, source, age = 0, extra = []) {
      if (source === sounder) selectedDepth = value;
      socket.send(JSON.stringify({context: 'vessels.urn:mrn:signalk:uuid:fixture', updates: [{
        timestamp: new Date(Date.now() - age).toISOString(), $source: source, values: [{path: depthPath, value}, ...extra],
      }]}));
    },
  };
}

// Compare screen pixels to two independently calculated geographic lines in the tiles.
// The crossing must track the SVG boat after panning or zooming from either pane.
async function inspect(page, split, verifyPosition = true) {
  const chart = page.locator('#chart');
  const bounds = await chart.boundingBox();
  const marker = await page.locator('#boatG').evaluate(g => {
    const p = new DOMPoint(0, 0).matrixTransform(g.getScreenCTM());
    return { x: p.x, y: p.y };
  });
  const shot = PNG.sync.read(await page.screenshot({ clip: bounds }));
  const panes = split ? 2 : 1, width = Math.floor(shot.width / panes);
  for (let pane = 0; pane < panes; pane++) {
    let base = 0, nx = 0, ny = 0, sumX = 0, sumY = 0;
    for (let y = 0; y < shot.height; y += 2) {
      for (let x = 0; x < width; x += 2) {
        const i = 4 * (y * shot.width + pane * width + x);
        const matches = rgb => rgb.every((v, k) => Math.abs(v - shot.data[i + k]) <= 4);
        if (matches(water[pane])) base++;
        else if (matches(northSouth)) { sumX += x; nx++; }
        else if (matches(eastWest)) { sumY += y; ny++; }
      }
    }
    assert.ok(base > width * shot.height * .08, 'pane ' + pane + ' renders its source colors');
    if (verifyPosition) {
      assert.ok(nx > 20 && ny > 20, 'both chart landmark lines are visible');
      assert.ok(Math.abs(sumX / nx - (marker.x - bounds.x)) < 4, 'chart longitude lines up with boat');
      assert.ok(Math.abs(sumY / ny - (marker.y - bounds.y)) < 4, 'chart latitude lines up with boat');
    }
  }
  return marker;
}

async function rendered(page, split = false, verifyPosition = true) {
  let lastError;
  for (let attempt = 0; attempt < 35; attempt++) {
    try { return await inspect(page, split, verifyPosition); }
    catch (err) { lastError = err; await new Promise(resolve => setTimeout(resolve, 200)); }
  }
  const state = await page.locator('#chartWrap').evaluate(e => ({
    panes: [...e.querySelectorAll('.raster-pane')].map(p => ({ ...p.dataset })),
    source: document.getElementById('chartSourceStatus').textContent,
    images: [...e.querySelectorAll('#tileG image')].length,
    canvases: [...e.querySelectorAll('canvas')].map(c => [c.width, c.height]),
  }));
  if (process.env.PALOMA_PROOF_DIR) {
    await fs.mkdir(process.env.PALOMA_PROOF_DIR, { recursive: true });
    await page.screenshot({ path: path.join(process.env.PALOMA_PROOF_DIR, 'render-failure.png') });
  }
  throw new Error(lastError.message + ' ' + JSON.stringify(state), { cause: lastError });
}

test('MapLibre renders both sources with aligned overlays and a shared camera', async t => {
  const { page } = await setup(t);
  await page.waitForSelector('#boatG[data-position="fresh"]');
  await page.locator('#gaugeBtn').click();
  await page.locator('#compareCharts').click();
  await page.waitForSelector('#primaryRaster[data-renderer="maplibre"] .maplibregl-canvas');
  await page.waitForSelector('#comparisonRaster[data-renderer="maplibre"] .maplibregl-canvas');
  let marker = await rendered(page, true);
  await page.waitForFunction(() => ['primaryRaster', 'comparisonRaster'].every(
    id => document.getElementById(id).dataset.coverage === 'complete'));
  const chart = await page.locator('#chart').boundingBox();
  for (const [fraction, dx] of [[.25, 75], [.75, -45]]) {
    const x = chart.x + chart.width * fraction, y = chart.y + chart.height * .64;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx, y + 22, { steps: 8 });
    await page.mouse.up();
    const moved = await rendered(page, true);
    assert.ok(Math.abs(moved.x - marker.x - dx) < 3, 'dragging either pane moves both cameras');
    await page.mouse.move(x, y);
    await page.mouse.wheel(0, -240);
    await page.waitForFunction(previous => Math.abs(document.querySelector('#boatG').getScreenCTM().f - previous) > 3, moved.y);
    marker = await rendered(page, true);
  }
  await page.locator('#ctrBtn').click();
  const centered = await rendered(page, true);
  assert.ok(Math.abs(centered.x - chart.x - chart.width / 4) < 3);
});

test('cold offline navigation restores the shell, bundled worker and version 1 tile cache', async t => {
  const app = await setup(t);
  await app.page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await app.page.waitForSelector('#boatG[data-position="fresh"]');
  // Force a new camera footprint after the service worker takes control.
  await app.page.locator('#zoomIn').click();
  await rendered(app.page);
  await app.page.waitForFunction(async () => (await (await caches.open('aw-shared-tiles-v1')).keys())
    .some(req => req.url.includes('/signalk/chart-tiles/') && req.url.endsWith('?v=1')));
  await app.page.close();
  await app.offline();
  const cold = await app.open();
  await cold.waitForSelector('#primaryRaster[data-renderer="maplibre"] .maplibregl-canvas');
  await rendered(cold, false, false);
  await cold.waitForFunction(() => document.querySelector('#chartSourceStatus').textContent.includes('saved catalogue'));
  assert.equal(await cold.locator('#boatG[data-position="fresh"]').count(), 0);
});

test('configured depth accepts the pinned sounder and propagates missing readings', async t => {
  const app = await setup(t);
  await app.page.waitForSelector('#boatG[data-position="fresh"]');
  const depth = app.page.locator('#depthTxt');
  assert.equal(await depth.textContent(), '—');
  app.delta(7.2, sounder, 310_000);
  await app.page.waitForSelector('#depthTxt.vstale');
  assert.equal(await depth.textContent(), '7.2');
  app.delta(4.2, sounder);
  await app.page.waitForFunction(() => document.querySelector('#dBow').textContent === '6.4');
  // Temperature from this update proves the same delta reached the view.
  app.delta(90, 'fixture.other', 0, [{ path: 'environment.water.temperature', value: 301.15 }]);
  await app.page.waitForFunction(() => document.querySelector('#wtempTxt').textContent === '28.0');
  assert.equal(await depth.textContent(), '4.2');
  app.delta(0.5, sounder);
  await app.page.waitForFunction(() => document.querySelector('#dKeel').classList.contains('drw'));
  assert.equal(await depth.textContent(), '0.5');
  assert.equal(await app.page.locator('#dTrue').textContent(), '2.0');
  assert.equal(await app.page.locator('#dBow').textContent(), '2.7');
  if (process.env.PALOMA_PROOF_DIR) {
    await fs.mkdir(process.env.PALOMA_PROOF_DIR, { recursive: true });
    await app.page.locator('.card[data-instrument="depth"]').screenshot({
      path: path.join(process.env.PALOMA_PROOF_DIR, 'depth.png'),
    });
  }
  app.delta(null, sounder);
  await app.page.waitForFunction(() => ['depthTxt', 'dTrue', 'dKeel', 'dBow'].every(
    id => document.getElementById(id).textContent === '—'));
});

test('SVG charts stay usable without WebGL and disabled depth stays hidden', async t => {
  const { page } = await setup(t, { webgl: false, depthEnabled: false });
  await page.waitForSelector('#boatG[data-position="fresh"]');
  assert.equal(await page.locator('[data-instrument="depth"].card').isVisible(), false);
  await page.waitForSelector('#primaryRaster[data-renderer="svg"]', { state: 'attached' });
  await rendered(page);
  await page.locator('#gaugeBtn').click();
  await page.locator('#compareCharts').click();
  await rendered(page, true);
});

test('coverage and missing tile warnings follow the selected chart', async t => {
  const { page } = await setup(t);
  await page.waitForSelector('#boatG[data-position="fresh"]');
  await page.locator('#gaugeBtn').click();
  for (const [id, warning] of [['outside', 'Outside chart coverage'], ['failure', 'Chart tiles unavailable']]) {
    await page.locator('#chartToolsBtn').click();
    await page.selectOption('#chartSource', id);
    await page.locator('#chartToolsClose').click();
    await page.waitForFunction(text => document.querySelector('#chartWarning').textContent.includes(text), warning);
    assert.ok(await page.locator('#chartWarning').isVisible());
  }
});
