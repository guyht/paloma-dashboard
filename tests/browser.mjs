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

async function setup(t, { webgl = true, depthEnabled = true, localUsage = false, enabledItems = [], receiver, seedFixture, anchor = false } = {}) {
  const profile = JSON.parse(await fs.readFile(path.join(root, 'boat.json')));
  profile.localUsage = localUsage;
  profile.items.depth.enabled = depthEnabled;
  for (const name of enabledItems) profile.items[name].enabled = true;
  profile.items.depth.signals.depth = { path: depthPath, source: sounder };
  const attemptedWrites = [], errors = [], tiles = new Map();
  const catalogue = Object.fromEntries(chartIds.map((id, i) => [id, {
    name: ['Fixture soundings', 'Fixture satellite'][i], format: 'png', scheme: i ? 'tms' : 'xyz',
    url: '/signalk/chart-tiles/' + id + '/{z}/{x}/{y}.png?v=1', minzoom: 0, maxzoom: 20,
  }]));
  catalogue.styled = { name: 'Local vector chart', type: 'mapstyleJSON', url: '/fixture/style.json' };
  catalogue.outside = { ...catalogue[chartIds[0]], name: 'Outside coverage', bounds: [0, 0, 1, 1] };
  catalogue.failure = { ...catalogue[chartIds[0]], name: 'Missing tiles', url: '/unavailable/{z}/{x}/{y}.png' };
  let online = true, selectedDepth = null;
  let anchorNotification = { state: 'normal', message: 'Holding position', method: [] };
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost'), p = url.pathname;
    const json = value => res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(value));
    if (!online) return res.writeHead(503).end();
    if (receiver && p.startsWith('/plugins/paloma-usage-local/')) {
      if (req.headers.authorization !== 'Bearer fixture-collector') return res.writeHead(401).end();
      if (p.endsWith('/status')) return json({collector:'paloma-usage-local'});
      if (p.endsWith('/batches') && req.method === 'POST') {
        let raw='';for await (const part of req) raw+=part;
        receiver.push(JSON.parse(raw));return res.writeHead(204).end();
      }
    }
    if (seedFixture && p === '/signalk/chart-tiles/cache/' + chartIds[0] && req.method === 'POST') {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      seedFixture.payload = JSON.parse(Buffer.concat(chunks).toString());
      return res.writeHead(202, {'content-type':'application/json'}).end(JSON.stringify(seedFixture.job));
    }
    if (seedFixture && p === '/signalk/chart-tiles/cache/jobs' && req.method === 'GET') return json([seedFixture.job]);
    if (req.method !== 'GET') {
      attemptedWrites.push([req.method, p]);
      return res.writeHead(405).end();
    }
    if (p === '/fixture/style.json') return json({
      version: 8, sources: {
        coast: { type: 'vector', tiles: ['./vector/{z}/{x}/{y}.pbf'], maxzoom: 14 },
        elevation: { type: 'raster-dem', tiles: ['./dem/{z}/{x}/{y}.png'], maxzoom: 12, tileSize: 256 }
      }, terrain: { source: 'elevation' }, layers: [
        { id: 'water', type: 'fill', source: 'coast', 'source-layer': 'sea', paint: { 'fill-color': '#213cc8' } }
      ]
    });
    if (p.startsWith('/fixture/vector/')) {
      // A complete extent-4096 polygon in a single MVT layer called sea.
      return res.writeHead(200, { 'content-type': 'application/vnd.mapbox-vector-tile' })
        .end(Buffer.from('1a1e0a0373656112121803220e0900001a804000008040ff3f000f2880207802', 'hex'));
    }
    if (p.startsWith('/fixture/dem/')) {
      if (!tiles.has('DEM')) {
        const dem = new PNG({ width: 256, height: 256 });
        for (let i = 0; i < dem.data.length; i += 4) dem.data.set([1, 134, 160, 255], i);
        tiles.set('DEM', PNG.sync.write(dem));
      }
      return res.writeHead(200, { 'content-type': 'image/png' }).end(tiles.get('DEM'));
    }
    if (p === '/signalk/v2/api/resources/charts') return json(catalogue);
    if (anchor && p === '/signalk/v1/api/vessels/self/navigation/anchor') {
      const node = value => ({ value, timestamp: new Date().toISOString(), $source: 'hoekens-anchor-alarm' });
      return json({ state: node('on'), position: node({ latitude: position.latitude + 0.0006, longitude: position.longitude }),
        watchZone: node({ type: 'circle', radius: 60 }), currentRadius: node(54), maxRadius: node(120) });
    }
    if (anchor && p === '/signalk/v1/api/vessels/self/notifications/navigation/anchor') {
      return json({ value: anchorNotification, timestamp: new Date().toISOString(), $source: 'hoekens-anchor-alarm' });
    }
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
  let connections = 0, silent = false;
  await context.routeWebSocket('**/*', ws => {
    if (!online || new URL(ws.url()).host !== new URL(origin).host) return ws.close();
    socket = ws; connections++;
    const self = 'vessels.urn:mrn:signalk:uuid:fixture';
    let feed;
    ws.onMessage(message => {
      if (feed || JSON.parse(String(message)).context !== 'vessels.self') return;
      ws.send(JSON.stringify({ self }));
      const publishFix = () => { if (!silent) ws.send(JSON.stringify({ context: self, updates: [{
        timestamp: new Date().toISOString(), $source: 'fixture.gps', values: [
          { path: 'navigation.position', value: position }, { path: 'navigation.headingTrue', value: 0.5 },
        ],
      }] })); };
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
    silent() { silent = true; return () => { silent = false; }; },
    connections: () => connections,
    anchor(state) { anchorNotification = { state, message: state === 'normal' ? 'Holding position' : 'Anchor alarm', method: [] }; },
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
  await page.waitForSelector('#boatG[data-position="fresh"]', { state: 'attached' });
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
  const center = page.getByRole('button', { name: 'Center on boat', exact: true });
  await center.click();
  // The previous frame can still have aligned tiles and overlays after the click.
  await page.waitForSelector('#ctrBtn[aria-pressed="true"]');
  const centered = await rendered(page, true);
  assert.ok(Math.abs(centered.x - chart.x - chart.width / 4) < 3, 'boat is centered horizontally in the primary pane');
  assert.ok(Math.abs(centered.y - chart.y - chart.height / 2) < 3, 'boat is centered vertically in the primary pane');
  if (process.env.PALOMA_PROOF_DIR) {
    await fs.mkdir(process.env.PALOMA_PROOF_DIR, { recursive: true });
    await page.locator('#chartStage').screenshot({ path: path.join(process.env.PALOMA_PROOF_DIR, 'split-chart-centered.png') });
  }
});

test('cold offline navigation restores the shell, bundled worker and version 1 tile cache', async t => {
  const app = await setup(t);
  await app.page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await app.page.waitForSelector('#boatG[data-position="fresh"]', { state: 'attached' });
  // Force a new camera footprint after the service worker takes control.
  await app.page.locator('#zoomIn').click();
  await rendered(app.page);
  await app.page.waitForFunction(async () => (await (await caches.open('paloma-dashboard:' + new URL('.', location.href).href + '|tiles:v1')).keys())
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
  await app.page.waitForSelector('#boatG[data-position="fresh"]', { state: 'attached' });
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

test('charts report unavailable without WebGL and disabled depth stays hidden', async t => {
  const { page } = await setup(t, { webgl: false, depthEnabled: false });
  await page.waitForSelector('#boatG[data-position="fresh"]', { state: 'attached' });
  assert.equal(await page.locator('[data-instrument="depth"].card').isVisible(), false);
  // MapLibre is the only chart renderer: without WebGL the chart pane is
  // replaced by an explicit unavailable notice rather than an SVG fallback.
  await page.waitForSelector('#primaryChartUnavailable:not([hidden])');
  assert.equal(await page.locator('#primaryRaster[data-renderer]').count(), 0);
  await page.locator('#gaugeBtn').click();
  await page.locator('#compareCharts').click();
  await page.waitForSelector('#comparisonChartUnavailable:not([hidden])');
});

test('coverage and missing tile warnings follow the selected chart', async t => {
  const { page } = await setup(t);
  await page.waitForSelector('#boatG[data-position="fresh"]', { state: 'attached' });
  await page.locator('#gaugeBtn').click();
  for (const [id, warning] of [['outside', 'Outside chart coverage'], ['failure', 'Chart tiles unavailable']]) {
    await page.locator('#chartToolsBtn').click();
    await page.selectOption('#chartSource', id);
    await page.locator('#chartToolsClose').click();
    await page.waitForFunction(text => document.querySelector('#chartWarning').textContent.includes(text), warning);
    assert.ok(await page.locator('#chartWarning').isVisible());
  }
});

test('saved viewport tiles survive trimming, reload and loss of the Pi', async t => {
  const app = await setup(t);
  const page = app.page;
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await page.waitForSelector('#boatG[data-position="fresh"]', { state: 'attached' });
  // Setup snapshots its layer options when the offline regions disclosure opens.
  await page.waitForSelector(`#chartSource option[value="${chartIds[0]}"]:enabled`, { state: 'attached' });
  await page.locator('#setBtn').click();
  await page.locator('#offlineRegions summary').click();
  await page.locator('#regionSource').selectOption(chartIds[0]);
  await page.locator('#regionName').fill('Harbour');
  await page.locator('#regionMin').fill('2'); await page.locator('#regionMax').fill('2');
  assert.equal(await page.locator('#regionEstimate').textContent(), '1 tiles within chart coverage.');
  await page.locator('#regionSave').click();
  const savedHarbour = 'Harbour · Fixture soundings · z2–2 · Device · 1/1 saved';
  try {
    await page.waitForFunction(text => document.querySelector('#regionList').textContent.includes(text), savedHarbour);
  } catch (error) {
    const status = await page.locator('#regionStatus').textContent();
    const list = await page.locator('#regionList').textContent();
    throw new Error(`Harbour save did not complete: ${status} ${list}`, { cause: error });
  }
  const url = await page.evaluate(async () => {
    const bucket = (await caches.keys()).find(key => key.startsWith('paloma-region-v1:'));
    const [request] = await (await caches.open(bucket)).keys();
    await caches.delete('paloma-dashboard:' + new URL('.', location.href).href + '|tiles:v1');
    return request.url;
  });
  assert.equal(new URL(url).pathname + new URL(url).search, `/signalk/chart-tiles/${chartIds[0]}/2/1/1.png?v=1`);
  await page.close(); await app.offline();
  const cold = await app.open();
  const tile = await cold.evaluate(async url => {
    const res = await fetch(url); return [res.status, res.headers.get('content-type')];
  }, url);
  assert.deepEqual(tile, [200, 'image/png']);
  await cold.waitForFunction(() => document.querySelector('#deviceCacheStatus').dataset.state === 'controlled');
  await cold.locator('#setBtn').click(); await cold.locator('#offlineRegions summary').click();
  await cold.waitForFunction(text => document.querySelector('#regionList').textContent.includes(text), savedHarbour);
  if (process.env.PALOMA_PROOF_DIR) {
    await fs.mkdir(process.env.PALOMA_PROOF_DIR, { recursive: true });
    await cold.locator('#offlineRegions').screenshot({ path: path.join(process.env.PALOMA_PROOF_DIR, 'offline-region-restored.png') });
  }
});


test('local vector tiles render and the terrain explorer measures chart coordinates', async t => {
  const { page } = await setup(t);
  await page.waitForSelector('#boatG[data-position="fresh"]', { state: 'attached' });
  await page.locator('#gaugeBtn').click();
  await page.locator('#chartToolsBtn').click();
  await page.selectOption('#chartSource', 'styled');
  await page.waitForSelector('#primaryRaster[data-renderer="maplibre-style"][data-coverage="complete"]');
  const shot = PNG.sync.read(await page.locator('#primaryRaster').screenshot());
  let blue = 0;
  for (let i = 0; i < shot.data.length; i += 4) {
    if (Math.abs(shot.data[i] - 33) < 3 && Math.abs(shot.data[i + 1] - 60) < 3 && Math.abs(shot.data[i + 2] - 200) < 3) blue++;
  }
  assert.ok(blue > shot.width * shot.height / 4, 'vector polygon painted in style color');
  await page.locator('#exploreChart').click();
  await page.waitForSelector('#chartStage[data-chart-3d]');
  assert.equal(await page.locator('#sceneControls').isVisible(), true);
  await page.waitForFunction(() => /relief|Terrain|Pitched chart/.test(document.querySelector('#sceneControls output').textContent));
  await page.locator('#sceneMeasure').click();
  const stage = await page.locator('#chartStage').boundingBox();
  await page.mouse.click(stage.x + 150, stage.y + 160);
  await page.mouse.click(stage.x + 250, stage.y + 190);
  await page.waitForFunction(() => /nm|km| m /.test(document.querySelector('#sceneControls output').textContent));
  await page.locator('#exploreChart').click();
  await page.waitForSelector('#chartStage[data-chart-3d]', { state: 'detached' });
  await page.locator('#chartToolsBtn').click();
  await page.selectOption('#chartSource', chartIds[0]);
  await page.waitForSelector('#primaryRaster[data-renderer="maplibre"][data-coverage="complete"]');
});

test('wind, bank, solar, climate and vessel cards display Signal K readings across pages', async t => {
  const app = await setup(t, { webgl: false, enabledItems: ['battery', 'solar', 'climate', 'energy'] });
  const { page } = app;
  await page.waitForSelector('#boatG[data-position="fresh"]', { state: 'attached' });
  const profile = JSON.parse(await fs.readFile(path.join(root, 'boat.json')));
  const signals = Object.assign({}, ...Object.values(profile.items).map(item => item.signals));
  const sample = (key, value) => ({ path: signals[key].path, value });
  const values = Object.entries({ windSpd: 5, windAng: 0, soc: 0.15, shuntPower: 0,
    epochSoc: 0.52, power: -24, amps: -2, volt: 12, solarW: 130, y1: 36000, y2: 0,
    y3: 72000, itemp: 298.15, hum: 0, loadW: 45, inverterW: 0 }).map(([key, value]) => sample(key, value));
  app.delta(4, sounder, 0, values);
  await page.waitForFunction(() => document.querySelector('#socTxt').textContent === '15%');
  assert.equal(await page.locator('#windSpd').textContent(), '9.7');
  assert.equal(await page.locator('#dirTxt').textContent(), 'N 029°');
  assert.equal(await page.locator('#needle').getAttribute('transform'), 'rotate(29 100 100)');
  assert.equal(await page.locator('#ticksG line').count(), 24);
  assert.equal(await page.locator('#epochSocTxt').textContent(), '52.0%');
  assert.equal(await page.locator('#socBar.red').count(), 1);
  assert.equal(await page.locator('#ampLbl').textContent(), 'DRAWING');
  assert.equal(await page.locator('#totW').textContent(), '130');
  assert.equal(await page.locator('#ydayTxt').textContent(), '30 Wh');
  assert.equal(await page.locator('#itempTxt').textContent(), '25.0');
  assert.equal(await page.locator('#humTxt').textContent(), '0');
  assert.equal(await page.locator('#boatIdentity').textContent(), 'Fixture vessel');
  assert.equal(await page.locator('#boatDraft').textContent(), '1.50 m');
  await page.locator('.pdot').nth(1).click();
  await page.waitForFunction(() => document.querySelector('#bankSocTxt').textContent === '15.0%');
  assert.equal(await page.locator('#bankPowerTxt').textContent(), '-24 W');
  await page.waitForFunction(() => document.querySelector('#energyLoadW').textContent === '45 W');
  assert.equal(await page.locator('#energySolarW').textContent(), '130 W');
  assert.equal(await page.locator('#eodBalance').textContent(), '—');
  assert.equal(await page.locator('#balanceMarker').isHidden(), true);
});

test('Pi region submission sends selected bounds and reports partial provider coverage separately', async t => {
  const fixture = {job:{id:5, chartName:'Fixture soundings', regionName:'Harbour', status:'Completed',
    totalTiles:4, cachedTiles:1, downloadedTiles:2, failedTiles:1}};
  const {page} = await setup(t, {seedFixture:fixture});
  await page.waitForSelector('#boatG[data-position="fresh"]', { state: 'attached' });
  await page.locator('#setBtn').click(); await page.locator('#offlineRegions summary').click();
  await page.locator('#regionSource').selectOption(chartIds[0]);
  await page.locator('#regionMin').fill('2'); await page.locator('#regionMax').fill('3');
  await page.locator('#regionSeed').click();
  await page.waitForFunction(() => document.querySelector('#regionList').textContent.includes('3/4 tiles reported · 1 failed'));
  const {payload} = fixture;
  assert.equal(payload.action, 'start'); assert.equal(payload.minZoom, 2); assert.equal(payload.maxZoom, 3);
  assert.ok(payload.bbox.minLat < position.latitude && payload.bbox.maxLat > position.latitude);
  assert.ok(payload.bbox.minLon < position.longitude && payload.bbox.maxLon > position.longitude);
  assert.deepEqual(await page.evaluate(async () => (await caches.keys()).filter(k => k.startsWith('paloma-region-v1:'))), []);
});

test('feedback can mark a screen area and retain a local comment across reload', async t => {
  const { page } = await setup(t, { localUsage: true, webgl: false });
  await page.waitForSelector('#boatG[data-position="fresh"]', { state: 'attached' });
  await page.locator('#setBtn').click();
  await page.locator('#addFeedback').click();
  await page.mouse.move(150, 180);
  await page.mouse.down();
  await page.mouse.move(250, 220);
  await page.mouse.up();
  await page.getByRole('textbox', {name:'Feedback'}).fill('Increase contrast here');
  await page.getByRole('button', {name:'Save comment'}).click();
  await page.locator('.feedback-picker').waitFor({state:'detached'});
  await page.reload();
  await page.waitForSelector('#boatG[data-position="fresh"]', { state: 'attached' });
  await page.locator('#setBtn').click();
  await page.getByText(/— Increase contrast here/).waitFor();
  const downloaded = page.waitForEvent('download');
  await page.locator('#exportUsage').click();
  const rows = JSON.parse(await fs.readFile(await (await downloaded).path(), 'utf8'));
  const note = rows.flatMap(row => row.events).find(e => e.kind === 'comment');
  assert.deepEqual([note.x,note.y,note.w,note.h], [150,180,100,40]);
});

test('a styled chart reports missing WebGL instead of an SVG fallback', async t => {
  const { page } = await setup(t, { webgl: false });
  await page.waitForSelector('#boatG[data-position="fresh"]', { state: 'attached' });
  await page.locator('#gaugeBtn').click();
  await page.locator('#chartToolsBtn').click();
  await page.selectOption('#chartSource', 'styled');
  await page.waitForFunction(() => document.querySelector('#chartSourceStatus').textContent.includes('WebGL unavailable'));
  assert.ok(await page.locator('#exploreChart').isDisabled());
  await page.selectOption('#chartSource', chartIds[0]);
  await page.waitForSelector('#primaryChartUnavailable:not([hidden])');
});

test('the stream reconnects after a silent socket without a reload', async t => {
  const app = await setup(t);
  const page = app.page;
  await page.waitForSelector('#boatG[data-position="fresh"]', { state: 'attached' });
  const before = app.connections();
  const restore = app.silent();   // socket stays OPEN but delivers nothing
  // 30 s of silence trips the watchdog, which reconnects within 5 s.
  for (let i = 0; i < 20 && app.connections() === before; i++) await new Promise(resolve => setTimeout(resolve, 2500));
  restore();
  assert.ok(app.connections() > before, 'a new socket replaced the silent one');
  await page.waitForSelector('#boatG[data-position="fresh"]', { state: 'attached' });
  assert.equal(page.url().includes('reload'), false);
});

test('measure reports great-circle distance and initial bearing', async t => {
  const { page } = await setup(t);
  await page.waitForSelector('#boatG[data-position="fresh"]', { state: 'attached' });
  if (await page.locator('#mobileChartToolsBtn').isVisible()) await page.locator('#mobileChartToolsBtn').click();
  await page.locator('#chartMeasureBtn').click();
  await page.waitForSelector('#measurePanel:not([hidden])');
  const chart = await page.locator('#chart').boundingBox();
  await page.mouse.click(chart.x + chart.width * 0.4, chart.y + chart.height * 0.5);
  await page.mouse.click(chart.x + chart.width * 0.55, chart.y + chart.height * 0.55);
  const result = page.locator('#measureResult');
  await page.waitForFunction(() => /\btrue$/.test(document.getElementById('measureResult').textContent));
  assert.match(await result.textContent(), /^(0 m · bearing unavailable|\d+(?:\.\d+)? (?:m|nm|km) · \d+° true)$/);
  await page.locator('#measureReset').click();
  await page.waitForFunction(() => !document.getElementById('measureStart').disabled === false);
});

test('anchor preview drags only the dashed draft and refuses to apply', async t => {
  const app = await setup(t, { anchor: true });
  const page = app.page;
  await page.waitForSelector('#boatG[data-position="fresh"]', { state: 'attached' });
  await page.evaluate(() => { const p = document.getElementById('mobileChartTools'); if (p) p.hidden = false; });
  await page.waitForSelector('#anchorPreviewBtn:not([hidden]):not([disabled])');
  await page.locator('#anchorPreviewBtn').click();
  await page.waitForSelector('#anchorPreviewPanel:not([hidden])');
  const liveRadius = await page.locator('#zoneL').getAttribute('r');
  const summary = page.locator('#anchorPreviewSummary');
  assert.match(await summary.textContent(), /from live anchor/);
  const before = (await summary.textContent()).match(/([\d.]+) m from live anchor/)[1];
  const handle = await page.locator('#anchorPreviewG [data-anchor-preview-handle="center"]').boundingBox();
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
  await page.mouse.down();
  await page.mouse.move(handle.x + handle.width / 2 + 45, handle.y + handle.height / 2 + 25, { steps: 6 });
  await page.mouse.up();
  await page.waitForFunction(previous => {
    const m = document.getElementById('anchorPreviewSummary').textContent.match(/([\d.]+) m from live anchor/);
    return m && m[1] !== previous;
  }, before);
  assert.equal(await page.locator('#zoneL').getAttribute('r'), liveRadius, 'live boundary unchanged');
  assert.equal(await page.locator('#anchorPreviewApply').isDisabled(), true);
  await page.keyboard.press('Escape');
  await page.waitForSelector('#anchorPreviewPanel', { state: 'hidden' });
  // A live alarm clears the draft instead of letting it linger.
  await page.locator('#anchorPreviewBtn').click();
  await page.waitForSelector('#anchorPreviewPanel:not([hidden])');
  app.anchor('alarm');
  await page.waitForSelector('#anchorPreviewPanel', { state: 'hidden', timeout: 25000 });
});

test('paired same-origin collector accepts local interaction batches', async t => {
  const receiver=[];
  const {page}=await setup(t,{localUsage:true,webgl:false,receiver});
  await page.waitForSelector('#boatG[data-position="fresh"]', { state: 'attached' });
  await page.evaluate(()=>{
    const settings=JSON.parse(localStorage.getItem('aw.shared.cfg') || '{}');
    settings.token='fixture-collector';
    localStorage.setItem('aw.shared.cfg',JSON.stringify(settings));
  });
  await page.reload();
  await page.waitForSelector('#boatG[data-position="fresh"]', { state: 'attached' });
  await page.locator('#setBtn').click();
  await page.getByText('Saved on device and synced to this Signal K server').waitFor();
  for(let i=0;i<40 && !receiver.some(row=>row.events.some(e=>e.kind==='click'));i++)
    await new Promise(resolve=>setTimeout(resolve,250));
  assert.ok(receiver.some(row=>row.events.some(e=>e.kind==='click')));
  assert.ok(!JSON.stringify(receiver).includes('fixture-collector'));
});
