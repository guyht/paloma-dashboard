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

// In rail layouts the chart tools sit directly in #chartToolRail and the popup
// trigger is hidden; on phones the same buttons live behind #mobileChartToolsBtn.
async function openChartTools(page, { touch = false } = {}) {
  if (await page.locator('#chartToolsBtn').isVisible()) return;
  const trigger = page.locator('#mobileChartToolsBtn');
  if (touch) await trigger.tap(); else await trigger.click();
}

// Setup and the page tabs live in the helm menu (1.7.9 shell). Click through it
// when the control is not already on screen.
async function helmClick(page, selector, index) {
  const target = index === undefined ? page.locator(selector) : page.locator(selector).nth(index);
  if (!(await target.isVisible())) {
    await page.locator('#helmMenuBtn').click();
    await page.waitForFunction(() => !document.getElementById('helmMenu').hidden);
  }
  await target.click();
}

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

async function setup(t, { webgl = true, depthEnabled = true, localUsage = false, enabledItems = [], receiver, seedFixture, relief, anchor, viewport = { width: 1200, height: 820 }, hasTouch = false, deviceScaleFactor = 1 } = {}) {
  const profile = JSON.parse(await fs.readFile(path.join(root, 'boat.default.json')));
  profile.localUsage = localUsage;
  if (relief) profile.relief = relief;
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
  const watchSource = 'hoekens-anchor-alarm';
  let watchNotification = {state:'normal',method:['visual'],message:'Watching'};
  const watchReading = value => ({ value, timestamp: new Date().toISOString(), $source: watchSource });
  const weatherRun = '2026-12-01T12:00:00Z';
  const weatherNext = '2026-12-01T15:00:00Z';
  const weatherBounds = [-100,-5,-48,29];
  const vortexRun = new Date(Date.now()-60_000).toISOString();
  const vortexBounds = [position.longitude-1,position.latitude-1,position.longitude+1,position.latitude+1];
  // A pressure field with one closed low and eight 4 hPa bands, sized to the
  // fixture chart's zoomed-in view so the isobars and the low are on screen.
  const isobarBounds = [position.longitude-0.0008,position.latitude-0.0006,position.longitude+0.0008,position.latitude+0.0006];
  const isobarGrid = (() => {
    const values = [];
    for (let y = 0; y < 19; y++) for (let x = 0; x < 25; x++) {
      values.push(1030 - 30 * Math.exp(-(((x - 16) ** 2 + (y - 9) ** 2) / 26)));
    }
    return { values };
  })();
  const vortex = {values:[],north:[]};
  for(let y=0;y<21;y++)for(let x=0;x<21;x++){
    const u=x-9.3,v=y-9.3,speed=Math.min(17,Math.hypot(u,v)*5);
    const angle=Math.atan2(v,u);
    vortex.values.push(-Math.sin(angle)*speed);
    vortex.north.push(-Math.cos(angle)*speed);
  }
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
    if (p === '/weather/vortex.json') return json({
      v:1,source:'Synthetic regional curl fixture',maxAgeMinutes:30,layers:{
        wind:{run:vortexRun,bounds:vortexBounds,width:21,height:21,frames:[{valid:vortexRun,url:'curl.json'}]}
      }
    });
    if (p === '/weather/curl.json') return json(vortex);
    if (p === '/weather/manifest.json') return json({
      v:1,source:'Browser fixture provider',maxAgeMinutes:180,layers:{
        wind:{run:weatherRun,bounds:weatherBounds,width:2,height:2,frames:[{valid:weatherRun,url:'wind0.json'},{valid:weatherNext,url:'wind1.json'}]},
        radar:{bounds:weatherBounds,width:2,height:2,frames:[{valid:weatherRun,url:'rain0.json'}]},
        lightning:{bounds:weatherBounds,frames:[{valid:weatherRun,url:'strike0.json'}]}
      }
    });
    if (p === '/weather/wind0.json') return json({values:[4,4,4,4],north:[0,0,0,0]});
    if (p === '/weather/wind1.json') return json({values:[15,15,15,15],north:[5,5,5,5]});
    if (p === '/weather/rain0.json') return json({values:[30,30,30,30]});
    if (p === '/weather/strike0.json') return json({points:[[-79.95,9.38,weatherRun]]});
    if (p === '/weather/isobars.json') {
      // The test sizes the pressure grid to the live chart view (query box) so
      // the fixture is deterministic at any zoom or CI viewport.
      const box = ['w','s','e','n'].map(key => Number(url.searchParams.get(key)));
      const bounds = box.every(Number.isFinite) && box[2] > box[0] && box[3] > box[1] ? box : isobarBounds;
      return json({
        v:1,source:'Isobar fixture provider',maxAgeMinutes:180,layers:{
          wind:{run:weatherRun,bounds:weatherBounds,width:2,height:2,frames:[{valid:weatherRun,url:'wind0.json'}]},
          pressure:{run:weatherRun,bounds,width:25,height:19,frames:[{valid:weatherRun,url:'pressure0.json?wx3=1'}]}
        }
      });
    }
    if (p === '/weather/pressure0.json') return json(isobarGrid);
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
    if (p.startsWith('/fixture/signed/')) {
      if (!tiles.has('signed DEM')) {
        const dem = new PNG({ width: 256, height: 256 });
        for (let i = 0; i < dem.data.length; i += 4) {
          // Terrarium: elevation = R*256+G+B/256-32768.
          const h = (i / 4 % 256 < 128 ? -80 : 75) + 32768;
          dem.data.set([h >> 8, h & 255, 0, 255], i);
        }
        tiles.set('signed DEM', PNG.sync.write(dem));
      }
      return res.writeHead(200, { 'content-type': 'image/png' }).end(tiles.get('signed DEM'));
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
    if (anchor && p === '/signalk/v1/api/vessels/self/navigation/anchor')
      return json({state:watchReading('on'),position:watchReading(position),watchZone:watchReading(anchor),currentRadius:watchReading(12),maxRadius:watchReading(31)});
    if (anchor && p === '/signalk/v1/api/vessels/self/notifications/navigation/anchor')
      return json(watchReading(watchNotification));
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
  const context = await browser.newContext({ viewport, hasTouch, deviceScaleFactor });
  await context.route(/^https?:/, route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  let socket, connections = 0, silent = false;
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
  // even when that software driver is flagged as slow, and test unavailable WebGL separately.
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
    // Measure and screenshot the design as it ships, not a fallback-font preview:
    // the type roles depend on the self-hosted faces being ready.
    await page.evaluate(() => document.fonts.ready);
    return page;
  };
  t.after(() => { assert.deepEqual(attemptedWrites, []); assert.deepEqual(errors, []); });
  return { page: await open(), open, context,
    offline() { online = false; return context.setOffline(true); },
    silentSocket() { silent = true; return () => { silent = false; }; },
    connections: () => connections,
    replaceChartAndReconnect() {
      catalogue[chartIds[0]].name = 'Reconnected chart';
      socket.close();
    },
    anchorAlarm() {
      watchNotification = {state:'alarm',method:['visual'],message:'Anchor Dragging'};
      this.delta(0, watchSource, 0, [{path:'notifications.navigation.anchor',value:watchNotification}]);
    },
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
  await app.page.waitForSelector('#boatG[data-position="fresh"]');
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
  const faces = await cold.evaluate(async () => {
    const specs = ['400 16px "Space Grotesk"', '600 40px "Chivo Mono"', '500 16px "Space Grotesk"'];
    return Promise.all(specs.map(async spec => (await document.fonts.load(spec)).map(face => face.status)));
  });
  assert.deepEqual(faces, [['loaded'], ['loaded'], ['loaded']]);
});

test('configured depth accepts the pinned sounder; the card keeps the sounding, its hour minimum and a 24 h line', async t => {
  const app = await setup(t);
  await app.page.waitForSelector('#boatG[data-position="fresh"]');
  const depth = app.page.locator('#depthTxt');
  assert.equal(await depth.textContent(), '—');
  app.delta(7.2, sounder, 310_000);
  await app.page.waitForSelector('#depthTxt.vstale');
  assert.equal(await depth.textContent(), '7.2');
  // A stale sounder is not a shallow-water fact, so it never sets "min 1 h".
  assert.equal(await app.page.locator('#depthMin1h').textContent(), '—');
  app.delta(4.2, sounder);
  await app.page.waitForFunction(() => document.querySelector('#depthTxt').textContent === '4.2');
  await app.page.waitForFunction(() => document.querySelector('#depthMin1h').textContent === '4.2');
  app.delta(0.5, sounder);
  await app.page.waitForFunction(() => document.querySelector('#depthTxt').textContent === '0.5');
  // The hour minimum is the shallowest of the hour and it stays there when the
  // sounding comes back up — that is what the secondary line is for.
  app.delta(3.1, sounder);
  await app.page.waitForFunction(() => document.querySelector('#depthTxt').textContent === '3.1');
  assert.equal(await app.page.locator('#depthMin1h').textContent(), '0.5');
  assert.equal(await app.page.locator('#depthCard .rail-spark').count(), 1);
  if (process.env.PALOMA_PROOF_DIR) {
    await fs.mkdir(process.env.PALOMA_PROOF_DIR, { recursive: true });
    await app.page.locator('.card[data-instrument="depth"]').screenshot({
      path: path.join(process.env.PALOMA_PROOF_DIR, 'depth.png'),
    });
  }
  app.delta(null, sounder);
  await app.page.waitForFunction(() => document.querySelector('#depthTxt').textContent === '—');
});

test('TRUE WIND, DEPTH and COURSE are the design cards, 2-up, in rail type', async t => {
  const app = await setup(t);
  const { page } = app;
  await page.waitForSelector('#boatG[data-position="fresh"]');
  await page.evaluate(() => document.fonts.ready);

  const wind = page.locator('#windCard');
  // The structure the design asks for, and the two things it does not have.
  assert.equal((await wind.locator('.rail-label').first().textContent()).toUpperCase(), 'TRUE WIND');
  assert.equal(await page.locator('#gustBtn').count(), 0, 'the RST GUST button is gone');
  assert.equal(await wind.locator('.wring, #needle, #trueNeedle, circle').count(), 0, 'the compass dial is gone');
  assert.equal(await page.locator('#trueWindSpd').count(), 1);
  assert.equal(await page.locator('#trueDirTxt').count(), 1);
  assert.equal(await page.locator('#gustTxt').count(), 1);
  assert.equal(await wind.locator('.rail-foot #windSpd').count(), 1, 'apparent wind is the footer reading');
  assert.equal(await wind.locator('.rail-foot #windAngleTxt').count(), 1);

  // COURSE exists at all, with the design's numerals and secondary line.
  assert.equal((await page.locator('#courseCard .rail-label').first().textContent()).toUpperCase(), 'COURSE');
  assert.equal(await page.locator('#courseCard #cogTxt').count(), 1);
  assert.equal(await page.locator('#courseCard #sogTxt').count(), 1);
  assert.equal(await page.locator('#courseCard #vmgTxt').count(), 1);

  // DEPTH is one line of label, and the short label is what makes it one line.
  assert.equal((await page.locator('#depthCard .rail-label').first().textContent()).toUpperCase(), 'DEPTH');
  assert.equal(await page.locator('#depthCard #depthMin1h').count(), 1);

  // Every card with a sparkline in the mockup has one, and none of them draws
  // text: the old chart's axis labels scaled down to ~5 px.
  for (const id of ['windCard', 'depthCard', 'courseCard']) {
    assert.equal(await page.locator('#' + id + ' .rail-spark').count(), 1, id + ' has its 24 h line');
    assert.equal(await page.locator('#' + id + ' svg text').count(), 0, id + ' draws no in-chart text');
  }

  // DEPTH and COURSE are the 2-up pair: one row, two columns of equal width.
  const boxes = await page.evaluate(() => ['depthCard', 'courseCard'].map(id => {
    const r = document.getElementById(id).getBoundingClientRect();
    return { id, x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) };
  }));
  assert.ok(Math.abs(boxes[0].y - boxes[1].y) <= 2, 'DEPTH and COURSE share a row: ' + JSON.stringify(boxes));
  assert.ok(boxes[1].x > boxes[0].x, 'COURSE sits to the right of DEPTH');
  assert.ok(Math.abs(boxes[0].w - boxes[1].w) <= 2, 'the pair is equal width: ' + JSON.stringify(boxes));

  // What the cards say when the boat is under way. The rail is fed the same
  // deltas the app gets from Signal K: apparent and true wind, COG/SOG, depth.
  const nowHour = Math.floor(Date.now() / 3600000);
  const buckets = {};
  for (let i = 23; i >= 0; i--) {
    const h = nowHour - i;
    buckets[h] = { g: +(8 + 6 * Math.sin(i / 3.2)).toFixed(1), n: 4, sx: 0.4, sy: 0.9,
      ssS: 0.6, ssN: 1, ps: +(4.2 + 1.8 * Math.sin(i / 2.4)).toFixed(2), pn: 1,
      ds: +(6.4 + 0.6 * Math.cos(i / 4)).toFixed(2), dn: 1 };
  }
  await page.evaluate(b => localStorage.setItem('aw.shared.hr', b), JSON.stringify(buckets));
  await page.reload();
  await page.waitForSelector('#boatG[data-position="fresh"]');
  const profile = JSON.parse(await fs.readFile(path.join(root, 'boat.default.json')));
  const signals = Object.assign({}, ...Object.values(profile.items).map(item => item.signals));
  const sample = (key, value) => ({ path: signals[key].path, value });
  app.delta(6.4, sounder, 0, [
    sample('windSpd', 7.2), sample('windAng', 0.73),          // 14.0 kn apparent, 42° starboard
    sample('trueWind', 7.2), sample('trueWindDirection', 5.86), // 336° true
    sample('sog', 2.6), sample('cog', 3.73),                  // 214° over ground
    sample('hdg', 3.6),
  ]);
  await page.waitForFunction(() => document.querySelector('#trueWindSpd').textContent === '14.0');
  await page.waitForFunction(() => document.querySelector('#cogTxt').textContent === '214');
  // A sparkline with 24 hours behind it draws a path, not an empty box.
  for (const id of ['windCard', 'depthCard', 'courseCard']) {
    assert.ok(await page.locator('#' + id + ' .rail-spark path').count() > 0, id + ' draws its 24 h line');
  }
  assert.equal(await page.locator('#windCard .rail-spark-head').textContent(), '24 h max ' + Math.round(Math.max(...Object.values(buckets).map(b => b.g))));
  assert.equal(await page.locator('#depthMin1h').textContent(), '6.4');

  // Typography audit over the three cards: nothing under 10 px, no label on a
  // second line, no pixel face, and no UA fallback.
  const audit = await page.evaluate(() => {
    const ids = ['windCard', 'depthCard', 'courseCard'];
    const small = [], wrapped = [], faces = [];
    for (const id of ids) {
      const card = document.getElementById(id);
      for (const el of card.querySelectorAll('*')) {
        const cs = getComputedStyle(el);
        const size = parseFloat(cs.fontSize);
        const own = Array.from(el.childNodes).some(n => n.nodeType === 3 && n.textContent.trim());
        if (own && size < 10) small.push(id + ' ' + el.tagName + '.' + el.className + ' ' + size + 'px');
        if (own) faces.push(cs.fontFamily);
        // A label that wrapped is taller than one line of its own type.
        if (own && (el.classList.contains('rail-label') || el.classList.contains('rail-word'))) {
          const line = size * 1.2;
          if (el.getBoundingClientRect().height > line + 1.5) {
            wrapped.push(id + ' ' + el.textContent.trim() + ' ' + el.getBoundingClientRect().height + 'px');
          }
        }
      }
    }
    return { small, wrapped, faces };
  });
  assert.deepEqual(audit.small, [], 'no text under 10 px in the three cards');
  assert.deepEqual(audit.wrapped, [], 'no label wraps to a second line');
  for (const face of audit.faces) {
    assert.doesNotMatch(face, /Silkscreen/i, 'rail cards take an app face, not a pixel face: ' + face);
    assert.match(face, /^(?:"Space Grotesk"|"Chivo Mono")/, 'rail cards lead with a self-hosted app face: ' + face);
  }

  if (process.env.PALOMA_PROOF_DIR) {
    await fs.mkdir(process.env.PALOMA_PROOF_DIR, { recursive: true });
    for (const id of ['windCard', 'depthCard', 'courseCard']) {
      await page.locator('#' + id).screenshot({ path: path.join(process.env.PALOMA_PROOF_DIR, id + '.png') });
    }
    // The three cards as one picture: the card region only, so the disabled
    // battery/solar/climate rows in this fixture are not mistaken for a gap.
    const clip = await page.evaluate(() => {
      const a = document.getElementById('windCard').getBoundingClientRect();
      const b = document.getElementById('courseCard').getBoundingClientRect();
      return { x: a.x, y: a.y, width: b.right - a.x, height: b.bottom - a.y };
    });
    await page.screenshot({ path: path.join(process.env.PALOMA_PROOF_DIR, 'rail.png'), clip });
  }
});

test('the three cards hold their lines on the 1024 helm', async t => {
  const app = await setup(t, { viewport: { width: 1024, height: 768 } });
  const { page } = app;
  await page.waitForSelector('#boatG[data-position="fresh"]');
  // A day of history, so the shot is the shipped card and not an empty band.
  const nowHour = Math.floor(Date.now() / 3600000);
  const buckets = {};
  for (let i = 23; i >= 0; i--) {
    const h = nowHour - i;
    buckets[h] = { g: +(8 + 6 * Math.sin(i / 3.2)).toFixed(1), n: 4, sx: 0.4, sy: 0.9,
      ssS: 0.6, ssN: 1, ps: +(4.2 + 1.8 * Math.sin(i / 2.4)).toFixed(2), pn: 1,
      ds: +(6.4 + 0.6 * Math.cos(i / 4)).toFixed(2), dn: 1 };
  }
  await page.evaluate(b => localStorage.setItem('aw.shared.hr', b), JSON.stringify(buckets));
  await page.reload();
  await page.waitForSelector('#boatG[data-position="fresh"]');
  const profile = JSON.parse(await fs.readFile(path.join(root, 'boat.default.json')));
  const signals = Object.assign({}, ...Object.values(profile.items).map(item => item.signals));
  const sample = (key, value) => ({ path: signals[key].path, value });
  app.delta(6.4, sounder, 0, [sample('windSpd', 7.2), sample('windAng', 0.73),
    sample('trueWind', 7.2), sample('trueWindDirection', 5.86), sample('sog', 2.6), sample('cog', 3.73)]);
  await page.waitForFunction(() => document.querySelector('#cogTxt').textContent === '214');
  // At the helm's own width the rail is ~370 px: no card may scroll sideways and
  // the 2-up pair must still be a pair.
  const rail = await page.evaluate(() => {
    const col = document.getElementById('gaugesCol');
    const boxes = ['depthCard', 'courseCard'].map(id => {
      const r = document.getElementById(id).getBoundingClientRect();
      return { id, x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width) };
    });
    const overflowing = ['windCard', 'depthCard', 'courseCard'].filter(id => {
      const el = document.getElementById(id);
      return el.scrollWidth - el.clientWidth > 1;
    });
    return { width: Math.round(col.getBoundingClientRect().width), boxes, overflowing };
  });
  assert.deepEqual(rail.overflowing, [], 'no rail card overflows at 1024');
  assert.ok(Math.abs(rail.boxes[0].y - rail.boxes[1].y) <= 2, 'DEPTH and COURSE still share a row at 1024');
  if (process.env.PALOMA_PROOF_DIR) {
    await page.locator('#gaugesCol').screenshot({ path: path.join(process.env.PALOMA_PROOF_DIR, 'rail-1024.png') });
    const clip = await page.evaluate(() => {
      const a = document.getElementById('windCard').getBoundingClientRect();
      const b = document.getElementById('courseCard').getBoundingClientRect();
      return { x: a.x, y: a.y, width: b.right - a.x, height: b.bottom - a.y };
    });
    await page.screenshot({ path: path.join(process.env.PALOMA_PROOF_DIR, 'cards-1024.png'), clip });
  }
});

test('without WebGL, no chart is shown but independent watch and instruments remain usable', async t => {
  const { page } = await setup(t, { webgl: false, depthEnabled: false });
  await page.waitForSelector('#primaryRaster[data-coverage="webgl"]', { state: 'attached' });
  await page.waitForSelector('#primaryChartUnavailable');
  assert.equal(await page.locator('.raster-pane canvas, #chart image').count(), 0);
  assert.equal(await page.locator('#chart').isVisible(), false);
  assert.equal(await page.locator('[data-instrument="depth"].card').isVisible(), false);
  assert.equal(await page.locator('#connChip').isVisible(), true);
  assert.equal(await page.locator('#watchSummary').isVisible(), true);
});

for (const kind of ['maplibre', 'maplibre-style']) test('context loss disables ' + kind + ' chart interactions without replacing the renderer', async t => {
  const { page } = await setup(t);
  if (kind === 'maplibre-style') {
    await page.waitForSelector('#primaryRaster[data-renderer="maplibre"][data-coverage="complete"]');
    await page.locator('#gaugeBtn').click();
    await openChartTools(page);
    await page.locator('#chartToolsBtn').click();
    await page.selectOption('#chartSource', 'styled');
    await page.locator('#chartToolsClose').click();
  }
  await page.waitForSelector('#primaryRaster[data-renderer="' + kind + '"][data-coverage="complete"]');
  await page.locator('#primaryRaster canvas').evaluate(canvas => {
    const gl = canvas.getContext('webgl2');
    const loss = gl?.getExtension('WEBGL_lose_context');
    if (!loss) throw new Error('WebGL context loss fixture unavailable');
    loss.loseContext();
  });
  await page.waitForSelector('#primaryChartUnavailable');
  assert.equal(await page.locator('#chart').isVisible(), false);
  assert.equal(await page.locator('#chart image').count(), 0);
  assert.equal(await page.locator('#watchSummary').isVisible(), true);
});

test('coverage and missing tile warnings follow the selected chart', async t => {
  const { page } = await setup(t);
  await page.waitForSelector('#boatG[data-position="fresh"]');
  await page.locator('#gaugeBtn').click();
  for (const [id, warning] of [['outside', 'Outside chart coverage'], ['failure', 'Chart tiles unavailable']]) {
    if (!(await page.locator('#chartToolsBtn').isVisible())) await openChartTools(page);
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
  await page.waitForSelector('#boatG[data-position="fresh"]');
  // Setup snapshots its layer options when the offline regions disclosure opens.
  await page.waitForSelector(`#chartSource option[value="${chartIds[0]}"]:enabled`, { state: 'attached' });
  await helmClick(page, '#setBtn');
  await page.locator('#offlineRegions summary').click();
  await page.locator('#regionSource').selectOption(chartIds[0]);
  await page.locator('#regionName').fill('Harbour');
  await page.locator('#regionMin').fill('2'); await page.locator('#regionMax').fill('2');
  assert.equal(await page.locator('#regionEstimate').textContent(), '1 tiles within chart coverage.');
  await page.locator('#regionSave').click();
  assert.deepEqual(await page.locator('#regionMin, #regionMax').evaluateAll(inputs => inputs.map(input => input.value)), ['2', '2']);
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
  await helmClick(cold, '#setBtn'); await cold.locator('#offlineRegions summary').click();
  await cold.waitForFunction(text => document.querySelector('#regionList').textContent.includes(text), savedHarbour);
  if (process.env.PALOMA_PROOF_DIR) {
    await fs.mkdir(process.env.PALOMA_PROOF_DIR, { recursive: true });
    await cold.locator('#offlineRegions').screenshot({ path: path.join(process.env.PALOMA_PROOF_DIR, 'offline-region-restored.png') });
  }
});


test('one Tools palette keeps Layers and Routes reachable across chart layouts', async t => {
  const app = await setup(t, { anchor: { type: 'circle', radius: 40 } });
  const { page } = app;
  const expand = page.locator('#gaugeBtn');
  const instruments = page.locator('#chartInstrumentsBtn');
  await page.waitForSelector('#boatG[data-position="fresh"]', { state: 'attached' });
  const alarm = page.locator('#alarmChip');
  // A real alarm from the anchor watch: the chip now lives in the app-level band,
  // so the band is up and armed for every layout the loop below walks through.
  await page.waitForFunction(() => document.getElementById('anchorBand').classList.contains('watch'));
  app.anchorAlarm();
  await page.waitForFunction(() => !document.getElementById('alarmChip').hidden);
  const alarmVisible = () => alarm.evaluate(el => {
    const rect = el.getBoundingClientRect();
    const at = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
    // The chip is a composed control (drawn icon + label), so the point under its
    // centre is one of its own children when it is the topmost thing there.
    return rect.width > 0 && !!at && el.contains(at);
  });
  for (const [width,height] of [[390,844], [375,667], [844,390], [1024,768], [1200,820]]) {
    await page.setViewportSize({ width, height });
    for (const full of [false, true]) {
      if (full) await expand.click();
      // The palette layout follows the viewport, not the page: after a resize the app
      // publishes data-controls on the next frame. Wait for the mode this viewport
      // implies before touching the palette instead of racing the relayout.
      const settled = await page.waitForFunction(() => {
        const page_ = document.getElementById('chartPage');
        const phone = matchMedia('(max-width:600px), (max-height:500px) and (orientation:landscape)').matches;
        const expected = phone ? 'phone' : page_.dataset.chartLayout === 'full' ? 'rail' : 'dashboard';
        return page_.dataset.controls === expected ? expected : false;
      });
      const controls = await settled.jsonValue();
      // The rail is up from 720 px in every layout; below that the same buttons
      // ride in one popup palette opened by the toolbar's Tools trigger.
      const railed = await page.evaluate(() => document.getElementById('chartPage').dataset.rail === 'on');
      const tools = railed
        ? page.locator('#chartToolsBtn') : page.locator('#mobileChartToolsBtn');
      // Opening the palette re-parents the toolbar (chartWrap.prepend), which detaches
      // the trigger mid-click; fire the toggle in the page instead.
      if (!railed) {
        await page.evaluate(() => document.querySelector('#mobileChartToolsBtn').click());
        await page.waitForSelector('#mobileChartToolsBtn[aria-expanded="true"]');
      }
      for (const id of ['#chartToolsBtn', '#rteBtn']) {
        const box = await page.locator(id).boundingBox();
        assert.ok(box && box.width >= 44 && box.height >= 44 && box.x >= 0 && box.x + box.width <= width, id);
      }
      // Measure may be absent from a layout (placeChartControls hides it), but when it
      // is offered it must still meet the 44 px target.
      const measure = await page.locator('#chartMeasureBtn').boundingBox();
      if (measure) assert.ok(measure.width >= 44 && measure.height >= 44, '#chartMeasureBtn');
      assert.ok(['rail', 'phone', 'dashboard'].includes(controls), `unexpected controls mode ${controls}`);
      // Instruments are a rail tool: one tap wherever the rail is up, and absent
      // on the phone where Gauges/Readings are the route to the gauges.
      assert.equal(await instruments.isVisible(), railed);
      assert.ok(await alarmVisible(), 'alarm stays unobscured with Tools open');
      if (full && process.env.PALOMA_UI_SCREENSHOTS)
        await page.screenshot({ path: path.join(process.env.PALOMA_UI_SCREENSHOTS, 'tools-' + width + '.png'), animations: 'disabled' });
      await page.locator('#chartToolsBtn').click();
      assert.equal(await page.locator('#chartSource').evaluate(el => el === document.activeElement), true);
      await page.keyboard.press('Escape');
      assert.equal(await tools.evaluate(el => el === document.activeElement), true);
      await tools.click();
      await page.locator('#rteBtn').click();
      assert.equal(await page.locator('#rteScrim').getAttribute('aria-labelledby'), 'chartRoutesTitle');
      assert.ok(await alarmVisible(), 'alarm stays unobscured with Routes open');
      await page.keyboard.press('Escape');
      if (full && controls === 'rail') {
        await tools.click();
        await instruments.click();
        await page.locator('#instrumentsDrawer #gaugesCol').waitFor({ state: 'visible' });
        assert.ok(await alarmVisible(), 'alarm stays unobscured with Instruments open');
        const instrumentRects = await page.locator('#gaugesCol').evaluate(el =>
          [...el.querySelectorAll('.card:not([hidden],.instrument-off)')].map(card => {
            const {top,bottom} = card.getBoundingClientRect();
            return {top,bottom, height: card.clientHeight, contents: card.scrollHeight};
          }));
        assert.ok(instrumentRects.every(rect => rect.contents <= rect.height + 2), 'individual instrument cards fit their contents');
        if (process.env.PALOMA_UI_SCREENSHOTS)
          await page.screenshot({ path: path.join(process.env.PALOMA_UI_SCREENSHOTS, 'instruments-' + width + '.png'), animations: 'disabled' });
        await page.keyboard.press('Escape');
        assert.equal(await tools.evaluate(el => el === document.activeElement), true);
        await expand.click();
      } else if (full) {
        // No instrument drawer on this layout; still collapse the full chart.
        await expand.click();
      }
    }
  }
});

// The phone palette is the only route to the tool buttons and Layers replaces it
// in place. A touch helm has no Escape key, so the layers panel must carry its
// own way back: open it, and get the palette back with the same layout.
for (const [width, height] of [[390, 844], [844, 390]]) test('phone Layers panel returns to the tools palette at ' + width + 'x' + height, async t => {
  const { page } = await setup(t, { viewport: { width, height }, hasTouch: true });
  await page.waitForSelector('#boatG[data-position="fresh"]');
  await page.waitForFunction(() => document.getElementById('chartPage').dataset.controls === 'phone');
  const palette = page.locator('#mobileChartTools'), layers = page.locator('#chartTools');
  const paletteLayout = () => page.locator('#mobileChartTools .tbtn').evaluateAll(btns => btns
    .map(btn => { const r = btn.getBoundingClientRect(); return [btn.id, Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)]; })
    .filter(([, , , w]) => w > 0));
  assert.equal(await palette.isVisible(), false);

  await page.locator('#mobileChartToolsBtn').tap();
  await palette.waitFor({ state: 'visible' });
  const before = await paletteLayout();
  assert.ok(before.length >= 3, 'the palette lists the tool buttons');

  await page.locator('#chartToolsBtn').tap();
  await layers.waitFor({ state: 'visible' });
  assert.equal(await palette.isVisible(), false, 'Layers replaces the palette');
  assert.equal(await page.locator('#chartToolsBack').isVisible(), true, 'the layers panel offers a written way back');

  await page.locator('#chartToolsBack').tap();
  await palette.waitFor({ state: 'visible' });
  assert.equal(await layers.isVisible(), false, 'Back closes the layers panel');
  assert.equal(await page.locator('#mobileChartToolsBtn').getAttribute('aria-expanded'), 'true');
  assert.deepEqual(await paletteLayout(), before, 'the palette returns with the same layout');

  // The Tools trigger is the other way out: it leads back to the palette instead
  // of closing every surface and leaving the user on a bare chart.
  await page.locator('#chartToolsBtn').tap();
  await layers.waitFor({ state: 'visible' });
  await page.locator('#mobileChartToolsBtn').tap();
  await palette.waitFor({ state: 'visible' });
  assert.equal(await layers.isVisible(), false);
});

test('anchor band carries the watch at app level and survives night mode and 150% text', async t => {
  const app = await setup(t, { anchor: { type: 'circle', radius: 40 } });
  const { page } = app;
  await page.waitForSelector('#boatG[data-position="fresh"]', { state: 'attached' });
  await page.waitForFunction(() => document.querySelector('#anchorBand').classList.contains('watch'));
  app.delta(6.4, sounder);
  await page.waitForFunction(() => document.querySelector('#abDepth').textContent === '6.4 m');
  const placement = await page.evaluate(() => {
    const band = document.getElementById('anchorBand');
    return { parent: band.parentElement.id, inPages: !!band.closest('#pages'), z: getComputedStyle(band).zIndex };
  });
  assert.deepEqual(placement, { parent: 'app', inPages: false, z: '40' });
  const cells = await page.evaluate(() => Object.fromEntries(
    ['abFrom','abBoundary','abBearing','abDrift','abDepth','abSwing','abMax'].map(id => [id, document.getElementById(id).textContent])));
  assert.equal(cells.abFrom, '12 m', 'distance from the anchor');
  assert.equal(cells.abBoundary, '28 m', 'metres left to the boundary');
  assert.equal(cells.abSwing, '30%', 'share of the watch radius the boat has used');
  assert.equal(cells.abMax, '31 m', 'furthest swing this watch');
  assert.match(cells.abBearing, /^\d{1,3}°$/, 'bearing to the anchor');
  assert.match(cells.abDepth, /^\d+\.\d m$/);
  // Both band actions are app-level and thumb-sized, whatever the layout.
  const acts = await page.evaluate(() => ['abRadiusBtn', 'abDisarmBtn'].map(id => {
    const button = document.getElementById(id), rect = button.getBoundingClientRect();
    return { id, w: rect.width, h: rect.height, disabled: button.disabled };
  }));
  for (const act of acts) {
    assert.ok(act.w >= 44 && act.h >= 44, `${act.id} is a 44 px target (${act.w}x${act.h})`);
  }
  assert.equal(acts.find(act => act.id === 'abDisarmBtn').disabled, false, 'Disarm is live while the watch is armed');
  assert.equal(acts.find(act => act.id === 'abRadiusBtn').disabled, false, 'Change radius is always reachable');
  // The alarm moved out of the status row, so raising it must not reflow that row.
  const rowHeight = () => page.locator('#chartPanel .nav-state-row').evaluate(el => el.getBoundingClientRect().height);
  const alarmVisible = () => page.locator('#alarmChip').evaluate(chip => {
    const rect = chip.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0 && chip === document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
  });
  const raiseAlarm = () => page.evaluate(() => {
    const chip = document.getElementById('alarmChip');
    const show = () => { chip.hidden = false; chip.textContent = '⚠ ANCHOR ALARM'; };
    new MutationObserver(() => { if (chip.hidden) show(); }).observe(chip, { attributeFilter: ['hidden'] });
    show();
  });
  for (const [width, height] of [[390,844], [1024,768]]) {
    await page.setViewportSize({ width, height });
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const withoutAlarm = await rowHeight();
    await raiseAlarm();
    await page.waitForFunction(() => !document.getElementById('alarmChip').hidden);
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert.equal(await rowHeight(), withoutAlarm, `alarm does not reflow the status row at ${width}x${height}`);
    for (const night of [true, false]) {
      await page.evaluate(value => document.getElementById('app').classList.toggle('night', value), night);
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      assert.ok(await alarmVisible(), `alarm visible in ${night ? 'night' : 'day'} mode at ${width}x${height}`);
      // 150% text: the band must wrap rather than clip, and the alarm must stay on screen.
      await page.evaluate(() => { document.getElementById('app').style.zoom = '1.5'; });
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      assert.ok(await alarmVisible(), `alarm visible at 150% text, ${night ? 'night' : 'day'}, ${width}x${height}`);
      const fits = await page.evaluate(() => {
        const band = document.getElementById('anchorBand');
        return band.scrollWidth <= band.clientWidth + 1 &&
          [...band.querySelectorAll('.ab-v,.ab-cell .lbl')].every(node => node.scrollWidth <= node.clientWidth + 1);
      });
      assert.ok(fits, `band fits its cells at 150% text, ${night ? 'night' : 'day'}, ${width}x${height}`);
      await page.evaluate(() => { document.getElementById('app').style.zoom = ''; });
    }
    if (process.env.PALOMA_PROOF_DIR) {
      await fs.mkdir(process.env.PALOMA_PROOF_DIR, { recursive: true });
      await page.screenshot({ path: path.join(process.env.PALOMA_PROOF_DIR, `anchor-band-${width}x${height}.png`), animations: 'disabled' });
    }
  }
});

test('anchor band degrades to em dashes and one short reason when the anchor API is missing', async t => {
  // No anchor option: both anchor endpoints 404 exactly as on the live helm,
  // whose Signal K has no navigation.anchor node (hoekens-anchor-alarm only).
  const { page } = await setup(t);
  await page.waitForSelector('#anchorBand', { state: 'attached' });
  await page.waitForFunction(() => {
    const band = document.getElementById('anchorBand');
    return !!band && band.classList.contains('open');
  }, null, { timeout: 45000 });
  await page.waitForFunction(() => {
    const reason = document.getElementById('abReason');
    return !!reason && /Anchor API/.test(reason.textContent);
  }, null, { timeout: 45000 });

  const state = await page.evaluate(() => ({
    fields: ['abFrom','abBoundary','abBearing','abDrift','abDepth','abSwing','abMax'].map(id => document.getElementById(id).textContent),
    reason: document.getElementById('abReason').textContent,
    watch: document.getElementById('abWatchLbl').textContent,
    // The raw, doubled line this replaced must not appear anywhere on the page.
    body: document.body.innerText,
    statusHidden: document.getElementById('anchorStatus').hidden,
    actions: ['abRadiusBtn','abDisarmBtn'].map(id => {
      const button = document.getElementById(id), rect = button.getBoundingClientRect();
      return { id, w: rect.width, h: rect.height, disabled: button.disabled };
    }),
  }));
  assert.deepEqual(state.fields, ['—','—','—','—','—','—','—'], 'every field blanks rather than guessing');
  assert.equal(state.watch, 'WATCH UNKNOWN');
  assert.equal(state.reason, 'Anchor API not on this Signal K (404)', 'one short reason, stated once');
  assert.equal((state.body.match(/Anchor API not on this Signal K/g) || []).length, 1, 'the reason is not duplicated');
  assert.doesNotMatch(state.body, /unavailable; Anchor/i, 'no message concatenated onto itself');
  assert.doesNotMatch(state.body, /\(404\)[\s\S]*\(404\)/, 'no repeated HTTP status text');
  assert.equal(state.statusHidden, true, 'the chart status row no longer repeats the band');
  for (const action of state.actions) {
    assert.ok(action.w >= 44 && action.h >= 44, `${action.id} stays a 44 px target while degraded (${action.w}x${action.h})`);
  }
  assert.equal(state.actions.find(action => action.id === 'abDisarmBtn').disabled, true, 'Disarm is honestly disabled without an anchor API');
  assert.equal(state.actions.find(action => action.id === 'abRadiusBtn').disabled, false, 'Change radius stays reachable');

  for (const [width, height] of [[1024, 768], [390, 844]]) {
    await page.setViewportSize({ width, height });
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const band = await page.evaluate(() => {
      const node = document.getElementById('anchorBand'), rect = node.getBoundingClientRect();
      const reason = document.getElementById('abReason');
      return { w: rect.width, h: rect.height, right: rect.right, bottom: rect.bottom,
        lines: Math.round(reason.getBoundingClientRect().height / parseFloat(getComputedStyle(reason).lineHeight) || 1),
        scroll: node.scrollWidth - node.clientWidth };
    });
    assert.ok(band.w > 0 && band.h > 0, `band present at ${width}x${height}`);
    assert.ok(band.right <= width + 1 && band.bottom <= height, `band inside the viewport at ${width}x${height}`);
    assert.ok(band.scroll <= 1, `band does not overflow at ${width}x${height}`);
    assert.ok(band.lines <= 2, `reason reads as at most two short lines at ${width}x${height}`);
  }
  // Full-chart mode is where an alarm matters most: the band must survive it.
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  if (!await page.evaluate(() => document.getElementById('app').classList.contains('mapfs'))) {
    await page.evaluate(() => document.getElementById('gaugeBtn').click());
  }
  await page.waitForFunction(() => document.getElementById('app').classList.contains('mapfs'));
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const full = await page.evaluate(() => {
    const node = document.getElementById('anchorBand'), rect = node.getBoundingClientRect();
    return { w: rect.width, visible: rect.height > 0 && rect.width > 0 && rect.bottom <= innerHeight };
  });
  assert.ok(full.visible, 'band stays up in full-chart mode');
  assert.ok(full.w >= 900, `band spans the width in full-chart mode (${full.w})`);
  if (process.env.PALOMA_PROOF_DIR) {
    await fs.mkdir(process.env.PALOMA_PROOF_DIR, { recursive: true });
    await page.screenshot({ path: path.join(process.env.PALOMA_PROOF_DIR, 'anchor-band-degraded-fullchart.png'), animations: 'disabled' });
  }
});

test('3D toggles the already visible chart canvas without opening a dialog', async t => {
  const { page } = await setup(t);
  const canvas = page.locator('#primaryRaster canvas');
  await page.waitForSelector('#primaryRaster[data-coverage="complete"]');
  const original = await canvas.elementHandle();
  await page.evaluate(() => {
    const mount = PalomaStyle.mountRelief;
    PalomaStyle.mountRelief = (map, ...args) => {
      const center = map.getCenter();
      window.flatFixture = { map, before: [center.lng, center.lat, map.getZoom()] };
      return mount(map, ...args);
    };
  });
  await page.locator('#exploreChart').click({ timeout: 3500 });
  await page.waitForSelector('#chartStage[data-chart-3d="true"]');
  assert.equal(await page.locator('dialog[open]').count(), 0);
  assert.ok(await page.evaluate(() => {
    const { map, before } = flatFixture, center = map.getCenter();
    return map.getPitch() > 0 && [center.lng, center.lat, map.getZoom()].every((v, i) => Math.abs(v - before[i]) < 1e-8);
  }), 'initial pitch keeps the same geography and zoom');
  assert.equal(await canvas.evaluate((el, other) => el === other, original), true);
  await page.locator('#exploreChart').click();
  await page.waitForSelector('#chartStage:not([data-chart-3d])');
  assert.equal(await canvas.evaluate((el, other) => el === other, original), true);
  assert.ok(await page.evaluate(() => {
    const { map, before } = flatFixture, center = map.getCenter();
    return map.getPitch() === 0 && [center.lng, center.lat, map.getZoom()].every((v, i) => Math.abs(v - before[i]) < 1e-8);
  }), 'round trip keeps the original flat camera at the same geography and scale');
});

test('3D guards source changes and leaves planning if the catalogue replaces the chart', async t => {
  const app = await setup(t);
  const {page} = app;
  await page.waitForSelector('#primaryRaster[data-coverage="complete"]');
  await page.locator('#exploreChart').click();
  assert.ok(await page.locator('#chartSource').isDisabled());
  assert.ok(await page.locator('#compareCharts').isDisabled());
  assert.ok(await page.locator('#chartToggle').isDisabled());
  await page.evaluate(id => {
    for (const name of ['chartToggle','compareCharts']) document.getElementById(name).dispatchEvent(new Event('click'));
    const picker = document.getElementById('chartSource');
    picker.value = id;
    picker.dispatchEvent(new Event('change'));
  }, chartIds[1]);
  assert.equal(await page.locator('#chartSource').inputValue(), chartIds[0]);
  assert.ok(await page.locator('#chartStage[data-chart-3d]:not(.comparing)').count());
  app.replaceChartAndReconnect();
  await page.waitForSelector('#chartStage:not([data-chart-3d])');
  await page.waitForFunction(() => document.querySelector('#chartSource').selectedOptions[0]?.label === 'Reconnected chart');
  assert.equal(await page.locator('#chartSource').isDisabled(), false);
});

test('3D renderer loss clears terrain before showing editable flat tools again', async t => {
  const {page} = await setup(t);
  await page.waitForSelector('#primaryRaster[data-coverage="complete"]');
  await openChartTools(page);
  await page.locator('#chartToolsBtn').click();
  await page.selectOption('#chartSource', 'styled');
  await page.waitForSelector('#primaryRaster[data-renderer="maplibre-style"][data-coverage="complete"]');
  await page.evaluate(() => {
    const mount = PalomaStyle.mountRelief;
    PalomaStyle.mountRelief = (map, ...args) => {
      window.lostFixtureMap = map;
      return mount(map, ...args);
    };
  });
  await page.locator('#exploreChart').click();
  await page.evaluate(() => lostFixtureMap.fire('webglcontextlost'));
  await page.waitForSelector('#primaryChartUnavailable');
  await page.waitForSelector('#chartStage:not([data-chart-3d])');
  assert.ok(await page.evaluate(() => lostFixtureMap.getPitch() === 0 && !lostFixtureMap.getTerrain()));
  await page.evaluate(() => lostFixtureMap.fire('webglcontextrestored'));
  await page.waitForSelector('#primaryRaster[data-coverage="complete"]');
});

test('3D and Full chart remain reachable on narrow and landscape phones', async t => {
  const { page } = await setup(t);
  for (const viewport of [{ width: 320, height: 640 }, { width: 667, height: 375 }]) {
    await page.setViewportSize(viewport);
    await page.waitForSelector('#primaryRaster[data-coverage="complete"]');
    const toggle = page.locator('#exploreChart'), full = page.locator('#gaugeBtn');
    const a = await toggle.boundingBox(), b = await full.boundingBox();
    assert.ok(a.x >= 0 && a.x + a.width <= viewport.width && b.x >= 0 && b.x + b.width <= viewport.width);
    assert.ok(Math.abs(a.y - b.y) < 4, 'both primary controls stay in the same row');
    if (!(await page.locator('.app.mapfs').count())) await full.click();
    await openChartTools(page);
    await page.locator('#chartWeatherBtn').click();
    const weather = page.locator('.weather-drawer');
    await weather.waitFor();
    await toggle.click({ timeout: 5000 });
    await page.waitForSelector('#chartStage[data-chart-3d]');
    const scene = page.locator('#sceneControls');
    const panel = await scene.boundingBox();
    const bottomStrip = await page.locator('.chart-status').boundingBox();
    const drawer = await weather.boundingBox();
    assert.ok(panel.y + panel.height <= bottomStrip.y, 'planning controls clear the fullscreen status strip');
    assert.ok(drawer.y + drawer.height <= panel.y || drawer.x >= panel.x + panel.width ||
      panel.x >= drawer.x + drawer.width, 'weather and planning controls do not overlap');
    await page.locator('#sceneMeasure').click({timeout:5000});
    await page.locator('#sceneEndpointB').click({timeout:5000});
    assert.equal(await page.locator('#chartScale').isVisible(), false);
    assert.equal(await page.locator('.maplibregl-ctrl-zoom-in,.maplibregl-ctrl-zoom-out').count(), 0);
    assert.equal(await page.locator('.maplibregl-ctrl-compass').isVisible(), true);
    await toggle.click({ timeout: 5000 });
    await page.waitForSelector('#chartStage:not([data-chart-3d])');
    await weather.getByRole('button',{name:'Close',exact:true}).click();
  }
});

test('local vector tiles render and the terrain explorer measures chart coordinates', async t => {
  const { page } = await setup(t);
  await page.waitForSelector('#boatG[data-position="fresh"]');
  await page.locator('#gaugeBtn').click();
  if (!(await page.locator('#chartToolsBtn').isVisible())) await openChartTools(page);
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
  await page.waitForFunction(() => document.querySelector('#sceneControls output').textContent.includes('Terrain from chart'));
  await page.locator('#sceneMeasure').click();
  const map = page.locator('#primaryRaster .maplibregl-canvas');
  await map.click({ position: { x: 150, y: 160 } });
  await map.click({ position: { x: 250, y: 190 } });
  const result = page.locator('#sceneControls output');
  const before = await result.innerText();
  assert.match(before, /true$/);
  await map.click({ position: { x: 300, y: 210 } });
  assert.equal(await result.innerText(), before, 'third click does not replace the endpoints');
  const points = page.locator('.scene-endpoint');
  assert.equal(await points.count(), 2);
  const endpoint = await points.first().boundingBox();
  await page.mouse.move(endpoint.x + endpoint.width / 2, endpoint.y + endpoint.height / 2);
  await page.mouse.down();
  await page.mouse.move(endpoint.x + 54, endpoint.y + 48, { steps: 6 });
  await page.mouse.up();
  assert.notEqual(await result.innerText(), before, 'dragging an endpoint recalculates the ruler');
  const beforeReplace = await result.innerText();
  await page.locator('#sceneEndpointB').focus();
  await page.keyboard.press('Enter');
  assert.notEqual(await result.innerText(), beforeReplace, 'keyboard can replace endpoint B at chart center');
  await page.locator('#sceneMeasure').click();
  assert.equal(await points.count(), 2, 'leaving ruler mode retains the endpoints');
  await page.locator('#sceneMeasure').click();
  await page.locator('#sceneMeasureClear').click();
  assert.equal(await points.count(), 0);
  await page.locator('#exploreChart').click();
  if (!(await page.locator('#chartToolsBtn').isVisible())) await openChartTools(page);
  await page.locator('#chartToolsBtn').click();
  await page.selectOption('#chartSource', chartIds[0]);
  await page.waitForSelector('#primaryRaster[data-renderer="maplibre"][data-coverage="complete"]');
});

test('selected raster drapes over one signed land and seabed terrain mesh', async t => {
  const relief = { tiles: '/fixture/signed/{z}/{x}/{y}.png', encoding: 'terrarium',
    minzoom: 0, maxzoom: 0, bounds: [-180,-70,180,70], attribution: 'Fixture heights' };
  const { page } = await setup(t, { relief });
  await page.waitForSelector('#boatG[data-position="fresh"]');
  await page.locator('#gaugeBtn').click();
  await openChartTools(page);
  await page.locator('#chartToolsBtn').click();
  await page.selectOption('#chartSource', chartIds[0]);
  await page.evaluate(() => {
    const mount = PalomaStyle.mountRelief;
    PalomaStyle.mountRelief = (...args) => (window.reliefFixture = mount(...args));
  });
  await page.locator('#exploreChart').click({ timeout: 3500 });
  await page.waitForFunction(() => /Land and seabed relief/.test(document.querySelector('#sceneControls output').textContent));
  assert.ok(await page.locator('#chart').evaluate(svg => svg.inert));
  assert.match(await page.locator('#sceneControls').innerText(), /Planning only/);
  const screenshot = PNG.sync.read(await page.locator('#primaryRaster').screenshot());
  let chartPixels = 0;
  for (let k = 0; k < screenshot.data.length; k += 4) {
    if (water[0].every((channel, i) => Math.abs(screenshot.data[k + i] - channel) < 4)) chartPixels++;
  }
  assert.ok(chartPixels > screenshot.width * screenshot.height / 4, 'original chart colors draped on relief');
  const actual = await page.evaluate(() => [-45, 45].map(lon => reliefFixture.map.queryTerrainElevation([lon, 0])));
  assert.deepEqual(actual, [-80, 75]);
  await page.evaluate(() => reliefFixture.map.jumpTo({ center: [0, 80], zoom: 8 }));
  await page.getByText('Outside land and seabed data coverage').waitFor();
  await page.locator('#exploreChart').click();
  await page.waitForFunction(() => {
    const map = reliefFixture.map, center = map.getCenter();
    return Math.abs(center.lng) < 1e-5 && Math.abs(center.lat - 80) < 1e-5 && Math.abs(map.getZoom() - 8) < 1e-5 && map.getPitch() === 0 && !map.getTerrain();
  });
  await page.waitForSelector('#primaryRaster[data-coverage="complete"]');
});

test('wind and power cards display Signal K readings across pages', async t => {
  const app = await setup(t, { webgl: false, enabledItems: ['battery', 'solar', 'climate', 'energy'] });
  const { page } = app;
  await page.waitForSelector('#primaryChartUnavailable');
  const profile = JSON.parse(await fs.readFile(path.join(root, 'boat.default.json')));
  const signals = Object.assign({}, ...Object.values(profile.items).map(item => item.signals));
  const sample = (key, value) => ({ path: signals[key].path, value });
  const values = Object.entries({ windSpd: 5, windAng: 0, soc: 0.15, shuntPower: 0,
    epochSoc: 0.52, power: -24, amps: -2, volt: 12, solarW: 130, y1: 36000, y2: 0,
    y3: 72000, itemp: 298.15, hum: 0, loadW: 45, inverterW: 0 }).map(([key, value]) => sample(key, value));
  app.delta(4, sounder, 0, values);
  await page.waitForFunction(() => document.querySelector('#socTxt').textContent === '15');
  assert.equal(await page.locator('#windSpd').textContent(), '9.7');
  // The TRUE WIND card has no dial: the reading is the numeral, the angle sits
  // beside it as the design's "42° P" and the direction is a text line.
  assert.equal(await page.locator('#needle, #ticksG').count(), 0);
  assert.equal(await page.locator('#windAngleTxt').textContent(), '0° S');
  assert.equal(await page.locator('#trueDirTxt').count(), 1);
  assert.equal(await page.locator('#bankEpochSocTxt').textContent(), '52.0%');
  assert.equal(await page.locator('#socBar.red').count(), 1);
  assert.equal(await page.locator('#totW').textContent(), '130');
  assert.equal(await page.locator('#itempTxt').textContent(), '25.0');
  assert.equal(await page.locator('#humTxt').textContent(), '0');
  assert.equal(await page.locator('#boatIdentity').textContent(), 'Fixture vessel');
  assert.equal(await page.locator('#boatDraft').textContent(), '1.50 m');
  await helmClick(page, '.pdot', 1);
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
  await page.waitForSelector('#boatG[data-position="fresh"]');
  await helmClick(page, '#setBtn'); await page.locator('#offlineRegions summary').click();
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
  await page.waitForSelector('#primaryChartUnavailable');
  await helmClick(page, '#setBtn');
  await page.locator('#addFeedback').click();
  await page.mouse.move(150, 180);
  await page.mouse.down();
  await page.mouse.move(250, 220);
  await page.mouse.up();
  await page.getByRole('textbox', {name:'Feedback'}).fill('Increase contrast here');
  await page.getByRole('button', {name:'Save comment'}).click();
  await page.locator('.feedback-picker').waitFor({state:'detached'});
  await page.reload();
  await page.waitForSelector('#primaryChartUnavailable');
  await helmClick(page, '#setBtn');
  await page.getByText(/— Increase contrast here/).waitFor();
  const downloaded = page.waitForEvent('download');
  await page.locator('#exportUsage').click();
  const rows = JSON.parse(await fs.readFile(await (await downloaded).path(), 'utf8'));
  const note = rows.flatMap(row => row.events).find(e => e.kind === 'comment');
  assert.deepEqual([note.x,note.y,note.w,note.h], [150,180,100,40]);
});

test('styled and raster charts both refuse to render without WebGL', async t => {
  const { page } = await setup(t, { webgl: false });
  await page.waitForSelector('#primaryChartUnavailable');
  await page.locator('#gaugeBtn').click();
  if (!(await page.locator('#chartToolsBtn').isVisible())) await openChartTools(page);
  await page.locator('#chartToolsBtn').click();
  await page.selectOption('#chartSource', 'styled');
  await page.waitForFunction(() => document.querySelector('#chartSourceStatus').textContent.includes('Styled chart · offline regions unavailable · WebGL unavailable'));
  assert.ok(await page.locator('#exploreChart').isDisabled());
  await page.selectOption('#chartSource', chartIds[0]);
  await page.waitForFunction(() => document.querySelector('#chartSourceStatus').textContent.includes('Pi tiles + device cache · WebGL unavailable'));
  assert.equal(await page.locator('#chart image').count(), 0);
});

test('a silent socket reconnects without a reload', async t => {
  const app = await setup(t);
  const page = app.page;
  await page.waitForSelector('#boatG[data-position="fresh"]');
  const before = app.connections();
  const timeOrigin = await page.evaluate(() => performance.timeOrigin);
  const restore = app.silentSocket();   // OPEN socket that stops delivering deltas
  // 30 s of silence trips the watchdog, which reconnects within its 5 s tick.
  for (let i = 0; i < 20 && app.connections() === before; i++) await new Promise(resolve => setTimeout(resolve, 2500));
  restore();
  assert.ok(app.connections() > before, 'a new socket replaced the silent one');
  await page.waitForSelector('#boatG[data-position="fresh"]');
  assert.equal(await page.evaluate(() => performance.timeOrigin), timeOrigin, 'same document, no reload');
});

test('measure reports great-circle distance and initial true bearing', async t => {
  const { page } = await setup(t);
  await page.waitForSelector('#boatG[data-position="fresh"]');
  if (await page.locator('#mobileChartTools').evaluate(el => el.hidden)) await page.evaluate(() => document.querySelector('#mobileChartToolsBtn').click());
  await page.locator('#chartMeasureBtn').click();
  await page.waitForSelector('#measurePanel:not([hidden])');
  const chart = await page.locator('#chart').boundingBox();
  await page.mouse.click(chart.x + chart.width * 0.4, chart.y + chart.height * 0.5);
  await page.mouse.click(chart.x + chart.width * 0.55, chart.y + chart.height * 0.55);
  await page.waitForFunction(() => /\btrue$/.test(document.getElementById('measureResult').textContent));
  assert.match(await page.locator('#measureResult').textContent(),
    /^(0 m · bearing unavailable|\d+(?:\.\d+)? (?:m|nm|km) · \d+° true)$/);
  await page.locator('#measureReset').click();
  await page.waitForFunction(() => document.getElementById('measureStart').disabled);
});

test('paired same-origin collector accepts local interaction batches', async t => {
  const receiver=[];
  const {page}=await setup(t,{localUsage:true,webgl:false,receiver});
  await page.waitForSelector('#primaryChartUnavailable');
  await page.evaluate(()=>{
    const settings=JSON.parse(localStorage.getItem('aw.shared.cfg') || '{}');
    settings.token='fixture-collector';
    localStorage.setItem('aw.shared.cfg',JSON.stringify(settings));
  });
  await page.reload();
  await page.waitForSelector('#primaryChartUnavailable');
  await helmClick(page, '#setBtn');
  await page.getByText('Saved on device and synced to this Signal K server').waitFor();
  for(let i=0;i<40 && !receiver.some(row=>row.events.some(e=>e.kind==='click'));i++)
    await new Promise(resolve=>setTimeout(resolve,250));
  assert.ok(receiver.some(row=>row.events.some(e=>e.kind==='click')));
  assert.ok(!JSON.stringify(receiver).includes('fixture-collector'));
});

test('anchor preview adjusts only dashed geometry and cancels when an alarm arrives', async t => {
  const app = await setup(t, {anchor:{type:'circle',radius:40}});
  const {page} = app;
  await page.waitForSelector('#boatG[data-position="fresh"]');
  await page.locator('#gaugeBtn').click();
  await page.waitForSelector('#chartPage[data-chart-layout="full"]');
  await page.waitForSelector('#anchorPreviewBtn:not([disabled]):not([hidden])',{state:'attached'});
  await openChartTools(page);
  await page.locator('#anchorPreviewBtn').click();
  await page.waitForSelector('#anchorPreviewPanel');
  assert.equal(await page.locator('#anchorPreviewApply').isDisabled(), true);
  const original = await page.locator('#zoneL').getAttribute('r');
  const handle = page.locator('#anchorPreviewG [data-anchor-preview-handle="center"] circle');
  const box = await handle.boundingBox();
  await page.mouse.move(box.x + box.width/2, box.y + box.height/2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width/2 + 28, box.y + box.height/2 - 16, {steps:6});
  await page.mouse.up();
  await page.waitForFunction(lat=>Math.abs(document.querySelector('#anchorPreviewLat').valueAsNumber-lat)>0.000001, position.latitude);
  const radius = page.locator('#anchorPreviewRadius');
  const radiusHandle = await page.locator('#anchorPreviewG [data-anchor-preview-handle="radius"]').boundingBox();
  const rx = radiusHandle.x + radiusHandle.width/2, ry = radiusHandle.y + radiusHandle.height/2;
  await page.mouse.move(rx, ry);
  await page.mouse.down();
  await page.mouse.move(rx - 20, ry, {steps:5});
  await page.mouse.up();
  await page.waitForFunction(()=>document.querySelector('#anchorPreviewRadius').valueAsNumber < 40, null, {timeout:5000});
  await radius.fill('65');
  await radius.press('Tab');
  await page.waitForFunction(()=>document.querySelector('#anchorPreviewSummary').textContent.includes('40 → 65 m'));
  assert.equal(await page.locator('#zoneL').getAttribute('r'),original);
  assert.equal(await page.locator('#anchorPreviewApply').isDisabled(),true);
  app.anchorAlarm();
  await page.waitForSelector('#anchorPreviewPanel',{state:'hidden'});
  assert.equal(await page.locator('#anchorPreviewG').locator('circle').count(),0);
  await page.waitForFunction(()=>document.querySelector('#alarmChip').textContent.includes('Dragging'));
});

test('phone tap opens anchor preview; non-circular zones have no radius control', async t => {
  const {page} = await setup(t, {anchor:{type:'sector',radius:35,startAngle:300,endAngle:60},
    viewport:{width:390,height:844}, hasTouch:true});
  await page.waitForSelector('#anchorPreviewBtn:not([disabled]):not([hidden])',{state:'attached'});
  await openChartTools(page, { touch: true });
  await page.locator('#anchorPreviewBtn').tap();
  await page.waitForSelector('#anchorPreviewPanel');
  assert.equal(await page.locator('#anchorPreviewRadiusField').isHidden(),true);
  assert.equal(await page.locator('#anchorPreviewG polygon').count(),1);
  assert.match(await page.locator('#anchorPreviewSummary').textContent(),/sector shape preserved/);
  await page.locator('#anchorPreviewCancel').tap();
  await page.waitForSelector('#anchorPreviewPanel',{state:'hidden'});
});

test('Weather is visibly rendered in MapLibre, scrubbed by the shared time axis, and source-bound', async t => {
  const { page } = await setup(t,{viewport:{width:390,height:844},deviceScaleFactor:2,hasTouch:true});
  await page.waitForSelector('#boatG[data-position="fresh"]');
  await page.locator('#gaugeBtn').click();
  await page.waitForSelector('#primaryRaster[data-renderer="maplibre"][data-coverage="complete"]');
  const region = await page.locator('#primaryRaster').boundingBox();
  const clip = { x:region.x + 45, y:region.y + 106, width:120, height:48 };
  const before = await page.screenshot({clip});
  const statusBefore = await page.locator('.chart-status').boundingBox()
  await openChartTools(page);
  await page.getByRole('button',{name:'Weather',exact:true}).click();
  const drawer = page.locator('.weather-drawer');
  await drawer.locator('[role=status]').filter({hasText:'Simulated colors'}).waitFor();
  assert.match(await drawer.textContent(), /Synthetic preview/);
  await page.locator('#weatherLayersBtn').click();
  await page.waitForSelector('#weatherLayerSheet:not([hidden])');
  assert.equal(await page.locator('#weatherLayerSheet .weather-tile[data-layer="radar"]').isEnabled(),false);
  await page.locator('#weatherLayerSheet .weather-sheet-done').click();
  const first = await drawer.getAttribute('data-frame');
  let after;
  for(let i=0;i<10;i++){
    await new Promise(r=>setTimeout(r,100));
    after=await page.screenshot({clip});
    if(!before.equals(after)) break;
  }
  assert.notDeepEqual(after,before,'weather changes pixels above the controls, not just UI');
  await page.waitForSelector('.weather-drawer[data-flow="animated"]');
  const flowClip={ ...clip,width:240,height:175 };
  await new Promise(resolve=>setTimeout(resolve,280));
  const flowFrames=[];
  for(let i=0;i<4;i++){
    flowFrames.push(await page.screenshot({clip:flowClip}));
    await new Promise(resolve=>setTimeout(resolve,65));
  }
  let movingPairs=0;
  for(let i=1;i<flowFrames.length;i++){
    const a=PNG.sync.read(flowFrames[i-1]), b=PNG.sync.read(flowFrames[i]);
    let moved=0,stable=0;
    for(let p=0;p<a.data.length;p+=4){
      const delta=Math.abs(a.data[p]-b.data[p])+Math.abs(a.data[p+1]-b.data[p+1])+Math.abs(a.data[p+2]-b.data[p+2]);
      if(delta>12)moved++;
      else stable++;
    }
    if(moved>10 && stable>moved*8)movingPairs++;
  }
  assert.ok(movingPairs>=2,'localized trails move across multiple adjacent visible map frames');
  if(process.env.PALOMA_WEATHER_PROOF_DIR) {
    for(let i=0;i<8;i++){
      await page.screenshot({path:path.join(process.env.PALOMA_WEATHER_PROOF_DIR,i+'.png')});
      await new Promise(resolve=>setTimeout(resolve,65));
    }
  }
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.waitForSelector('.weather-drawer[data-flow="static"]');
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.waitForSelector('.weather-drawer[data-flow="animated"]');
  const dimensionToggle = page.locator('#exploreChart');
  await dimensionToggle.tap();
  await page.waitForSelector('#chartStage[data-chart-3d="true"]');
  await page.waitForSelector('.weather-drawer[data-flow="terrain-paused"]');
  assert.match(await drawer.innerText(), /Flow animation is paused in 3D/);
  assert.equal(await drawer.getAttribute('data-frame'), first, 'the selected forecast frame stays put');
  await dimensionToggle.tap();
  await page.waitForSelector('#chartStage:not([data-chart-3d])');
  await page.waitForSelector('.weather-drawer[data-flow="animated"]');
  assert.equal(await drawer.getAttribute('data-frame'), first, 'returning to 2D resumes on the same forecast frame');
  await page.locator('#weatherLayersBtn').click();
  await page.waitForSelector('#weatherLayerSheet:not([hidden])');
  await page.locator('#weatherLayerSheet .weather-tile[data-layer="current"]').click();
  await page.locator('#weatherLayerSheet .weather-sheet-done').click();
  await page.waitForSelector('.weather-drawer[data-flow="animated"]');

  const axis = page.locator('.time-axis')
  await axis.waitFor()
  const nowPin = await page.evaluate(() => {
    const pin = document.querySelector('.time-axis .ta-now').getBoundingClientRect()
    const rail = document.querySelector('.time-axis .ta-rail').getBoundingClientRect()
    return (pin.left - rail.left) / rail.width
  })
  assert.ok(Math.abs(nowPin - 1 / 3) < .005, 'now is pinned at 33 %')
  const rail=await axis.locator('.ta-rail').boundingBox()
  const boatBefore = await page.locator('#boatG').getAttribute('transform')
  const scaleBefore = await page.locator('#chartScale').textContent()
  const x=rail.x+rail.width/3,y=rail.y+rail.height/2
  await page.mouse.move(x,y)
  await page.mouse.down()
  await page.mouse.move(rail.x+rail.width*.78,y,{steps:9})
  await page.mouse.up()
  await page.waitForFunction(f=>document.querySelector('.weather-drawer').dataset.frame!==f, first)
  const boatAfter = await page.locator('#boatG').getAttribute('transform')
  assert.equal(await page.locator('#chartScale').textContent(), scaleBefore, 'scrubbing never changes zoom')
  const centre = value => /translate\(([\d.]+) ([\d.]+)\)/.exec(value ?? '')?.slice(1).map(Number) ?? []
  assert.deepEqual(centre(boatAfter), centre(boatBefore), 'scrubbing never re-centres the chart')
  const afterPin = await page.evaluate(() => {
    const pin = document.querySelector('.time-axis .ta-now').getBoundingClientRect()
    const rail = document.querySelector('.time-axis .ta-rail').getBoundingClientRect()
    return (pin.left - rail.left) / rail.width
  })
  assert.ok(Math.abs(afterPin - nowPin) < .002, 'the now-pin never moves while scrubbing')
  assert.match(await axis.textContent(), /No recorded data/, 'the axis labels the empty past')
  await axis.getByRole('button',{name:'Play',exact:true}).click()
  await axis.getByRole('button',{name:'Pause',exact:true}).waitFor()
  await page.waitForTimeout(1000)
  await axis.getByRole('button',{name:'Pause',exact:true}).click()
  await axis.getByRole('button',{name:'Back to now'}).click()
  const pickLayer = async id => {
    await page.locator('#weatherLayersBtn').click();
    await page.waitForSelector('#weatherLayerSheet:not([hidden])');
    await page.locator('#weatherLayerSheet .weather-tile[data-layer="'+id+'"]').click();
    await page.locator('#weatherLayerSheet .weather-sheet-done').click();
  };
  const overlaySwitch = async id => {
    await page.locator('#weatherLayersBtn').click();
    await page.waitForSelector('#weatherLayerSheet:not([hidden])');
    await page.locator('#weatherLayerSheet .weather-ov[data-overlay="'+id+'"]').click();
    await page.locator('#weatherLayerSheet .weather-sheet-done').click();
  };
  await pickLayer('wave');
  assert.match(await drawer.textContent(), /significant height/);
  // Wind arrows are an overlay, not a property of the wave field: switched
  // off there is no flow at all; switched back on they animate over the waves.
  await overlaySwitch('arrows');
  await page.waitForFunction(()=>!document.querySelector('.weather-drawer').dataset.flow);
  await overlaySwitch('arrows');
  await page.waitForSelector('.weather-drawer[data-flow="animated"]');
  if(process.env.PALOMA_PROOF_DIR) await page.screenshot({path:path.join(process.env.PALOMA_PROOF_DIR,'weather-mobile-preview.png')});
  await page.evaluate(() => window.PalomaWeather.configure({manifestUrl:'/weather/manifest.json'}));
  await drawer.locator('.weather-meta').filter({hasText:'Browser fixture provider'}).waitFor();
  await page.waitForSelector('.weather-drawer[data-frame]');
  assert.doesNotMatch(await drawer.textContent(), /Synthetic preview/);
  await page.locator('#weatherLayersBtn').click();
  await page.waitForSelector('#weatherLayerSheet:not([hidden])');
  assert.equal(await page.locator('#weatherLayerSheet .weather-tile[data-layer="wave"]').isEnabled(),false);
  await page.locator('#weatherLayerSheet .weather-tile[data-layer="radar"]').click();
  await page.locator('#weatherLayerSheet .weather-sheet-done').click();
  await page.waitForSelector('.weather-drawer[data-frame="2026-12-01T12:00:00.000Z"]');
  assert.match(await drawer.textContent(), /Observed .*12:00 UTC/);
  await pickLayer('lightning');
  await page.waitForSelector('.weather-drawer[data-frame="2026-12-01T12:00:00.000Z"]');
  assert.match(await drawer.textContent(), /no detections in this frame, not no lightning/);
  await drawer.getByRole('button',{name:'Close',exact:true}).click();
  await drawer.waitFor({state:'hidden'});
  await page.waitForSelector('#primaryRaster[data-renderer="maplibre"] canvas.maplibregl-canvas');
  assert.equal(await page.locator('.time-axis').count(), 0, 'the axis leaves with the weather overlay')
  const statusAfter = await page.locator('.chart-status').boundingBox()
  assert.equal(statusAfter.height, statusBefore.height, 'the previous bottom bar is restored untouched')
  assert.equal(statusAfter.y, statusBefore.y, 'the instrument rail never moves')

  if(process.env.PALOMA_WEATHER_REGIONAL_PROOF_DIR) {
    // Zoom from the flat harbour view to the broad coastal region, then use
    // a local deterministic curl to make adjacent headings visibly diverge.
    const chart = await page.locator('#primaryRaster').boundingBox();
    await page.mouse.move(chart.x + chart.width*.5,chart.y + chart.height*.42);
    for(let i=0;i<5;i++) await page.mouse.wheel(0,1150);
    await page.evaluate(() => window.PalomaWeather.configure({manifestUrl:'/weather/vortex.json'}));
    await openChartTools(page);
    await page.getByRole('button',{name:'Weather',exact:true}).click();
    await drawer.locator('.weather-meta').filter({hasText:'Synthetic regional curl fixture'}).waitFor();
    await page.waitForSelector('.weather-drawer[data-flow="animated"]');
    await new Promise(resolve=>setTimeout(resolve,300));
    for(let i=0;i<8;i++){
      await page.screenshot({path:path.join(process.env.PALOMA_WEATHER_REGIONAL_PROOF_DIR,i+'.png')});
      assert.equal(await drawer.getAttribute('data-flow'),'animated','regional flow remains animated through capture');
      await new Promise(resolve=>setTimeout(resolve,75));
    }
  }
});

test('the 3D planning view mirrors an active watch alarm', async t => {
  const app = await setup(t,{anchor:{type:'circle',radius:40}});
  const {page} = app;
  await page.waitForSelector('#primaryRaster[data-coverage="complete"]');
  await openChartTools(page);
  await page.locator('#chartToolsBtn').click();
  await page.selectOption('#chartSource','styled');
  await page.locator('#exploreChart').click();
  app.anchorAlarm();
  await page.locator('#sceneControls .scene-anchor-status').filter({ hasText:'Dragging' }).waitFor();
  await page.locator('#exploreChart').click();
  await page.locator('#alarmChip').filter({hasText:'Dragging'}).waitFor();
});


// The shell's mode switch is the redesign's primary navigation: it must set the
// view mode, mirror it on <body data-mode>, survive a reload within the session,
// and announce the change on the event the weather layer already listens to.
test('helm shell: mode switch drives data-mode, session memory and the weather field mode', async t => {
  const { page } = await setup(t, { viewport: { width: 1024, height: 768 } });
  await page.waitForSelector('#boatG[data-position="fresh"]');
  assert.equal(await page.locator('#appTitle').textContent(), 'PALOMA//HELM');
  assert.equal(await page.locator('.mode-opt').count(), 3);
  assert.equal(await page.locator('#statusBar').isVisible(), true, 'status bar is present at helm width');
  await page.evaluate(() => { window.__modes = []; window.addEventListener('paloma-map-mode', e => window.__modes.push(e.detail)); });
  await page.getByRole('button', { name: 'Sail', exact: true }).click();
  assert.equal(await page.evaluate(() => document.body.dataset.mode), 'sail');
  assert.equal(await page.evaluate(() => document.documentElement.dataset.mapMode), 'underway');
  assert.deepEqual(await page.evaluate(() => window.__modes), ['underway'], 'the weather layer hears the mode');
  // Weather follows: open the drawer against the fixture feed and watch the
  // pane's own mode change with the switch, not only the DOM attribute.
  await page.evaluate(() => window.PalomaWeather.open());
  await page.evaluate(() => window.PalomaWeather.configure({ manifestUrl: '/weather/manifest.json' }));
  await page.waitForFunction(() => window.PalomaWeather.field().layer);
  assert.equal(await page.evaluate(() => window.PalomaWeather.field().mode), 'sail');
  await page.getByRole('button', { name: 'Anchor', exact: true }).click();
  await page.waitForFunction(() => window.PalomaWeather.field().mode === 'anchor');
  assert.equal(await page.evaluate(() => document.body.dataset.mode), 'anchor');
  assert.equal(await page.evaluate(() => document.documentElement.dataset.mapMode), 'anchor');
  // Plan is its own mode on <body> and plans with the sail weather defaults.
  await page.getByRole('button', { name: 'Plan', exact: true }).click();
  assert.equal(await page.evaluate(() => document.body.dataset.mode), 'plan');
  assert.equal(await page.evaluate(() => window.PalomaWeather.field().mode), 'sail');
  assert.equal(await page.locator('.mode-opt[data-set-mode="plan"]').getAttribute('aria-pressed'), 'true');
  // Full chart keeps the shell: the mode switch and the menu must stay reachable.
  await page.locator('#sbFull').click();
  await page.waitForFunction(() => document.getElementById('app').classList.contains('mapfs'));
  assert.equal(await page.locator('#modeSwitch').isVisible(), true, 'mode switch survives full chart');
  assert.equal(await page.locator('#helmMenuBtn').isVisible(), true, 'menu survives full chart');
  await page.locator('#sbFull').click();
  await page.waitForFunction(() => !document.getElementById('app').classList.contains('mapfs'));
  if (process.env.PALOMA_PROOF_DIR) {
    const proof = process.env.PALOMA_PROOF_DIR;
    // Night is the design's reference theme: day -> night.
    await page.locator('#helmMenuBtn').click();
    await page.locator('#themeBtn').click();
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Anchor', exact: true }).click();
    await page.waitForTimeout(350);
    await page.screenshot({ path: path.join(proof, 'shell-1024-anchor.png') });
    await page.getByRole('button', { name: 'Sail', exact: true }).click();
    await page.waitForTimeout(350);
    await page.screenshot({ path: path.join(proof, 'shell-1024-sail.png') });
    await page.locator('#helmMenuBtn').click();
    await page.waitForTimeout(250);
    await page.screenshot({ path: path.join(proof, 'shell-1024-menu.png') });
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Plan', exact: true }).click();
  }
  // Session memory: a reload keeps the choice; a fresh device starts at anchor.
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#boatG[data-position="fresh"]');
  assert.equal(await page.evaluate(() => document.body.dataset.mode), 'plan');
  assert.equal(await page.locator('.mode-opt[data-set-mode="plan"]').getAttribute('aria-pressed'), 'true');
});

test('helm shell: phone keeps the switch, dot, clock and menu and drops the status bar', async t => {
  const { page } = await setup(t, { viewport: { width: 390, height: 844 }, hasTouch: true });
  await page.waitForSelector('#boatG[data-position="fresh"]');
  assert.equal(await page.locator('#appTitle').isVisible(), false, 'no wordmark on a phone');
  assert.equal(await page.locator('.mode-opt').count(), 3);
  assert.equal(await page.locator('#clock').isVisible(), true);
  assert.equal(await page.locator('#helmMenuBtn').isVisible(), true);
  assert.equal(await page.locator('#statusBar').isVisible(), false, 'status bar needs 720 px');
  // The menu is the only route to the other pages, Setup and the theme.
  await page.locator('#helmMenuBtn').click();
  assert.equal(await page.locator('.pdot').count(), 3);
  await page.locator('.pdot').nth(1).click();
  await page.waitForFunction(() => document.querySelectorAll('.pdot')[1].classList.contains('on'));
  assert.equal(await page.locator('.pdot').nth(1).getAttribute('aria-current'), 'page');
  if (process.env.PALOMA_PROOF_DIR) {
    await page.locator('#helmMenuBtn').click();
    await page.locator('#themeBtn').click();
    await page.keyboard.press('Escape');
    await page.locator('#helmMenuBtn').click();
    await page.locator('.pdot').nth(0).click();
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(process.env.PALOMA_PROOF_DIR, 'shell-390-anchor.png') });
  }
});

// The chrome draws its icons. A borrowed font glyph carries the text font's
// weight, baseline and shape, which is why the chrome read as assembled rather
// than designed — and the triangle it used for AIS traffic means "warning" in
// every marine convention. Guard both halves of that: no glyph in the DOM, and
// every control a thumb-sized target with every icon drawn at least at 20 px.
const ICON_GLYPHS = /[\u25cc\u25cf\u2715\u2716\u2717\u263c\u2699\u26a0\u2693\u26f5\u21c4\u2303\u27f3\uff0b\u22b9\u2b26\u25ab\u25ce\u2301\u25b2\u25eb\u2922\u263e\u2713]/;

for (const [layout, viewport, hasTouch] of [
  ['phone', { width: 390, height: 844 }, true],
  ['tablet', { width: 768, height: 1024 }, true],
  ['helm', { width: 1024, height: 768 }, false],
  ['desk', { width: 1200, height: 820 }, false],
]) test('chrome icons are drawn and every control is a 44 px target (' + layout + ')', async t => {
  const { page } = await setup(t, { viewport, hasTouch });
  await page.waitForSelector('#boatG[data-position="fresh"]');
  await page.waitForSelector('#connChip .ic', { state: 'attached' });
  // Give the renderers a frame to settle the tool rail and the chart cluster.
  await page.waitForTimeout(300);

  const report = await page.evaluate(glyphSource => {
    const glyphs = new RegExp(glyphSource);
    const visible = el => {
      const r = el.getBoundingClientRect(), s = getComputedStyle(el);
      return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' &&
        s.display !== 'none' && s.opacity !== '0' && !el.closest('[hidden]');
    };
    const glyphText = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      if (!glyphs.test(node.nodeValue)) continue;
      const el = node.parentElement;
      if (!el || !visible(el) || el.closest('svg')) continue;
      glyphText.push({ tag: el.tagName.toLowerCase(), cls: el.className && el.className.baseVal === undefined ? el.className : '', text: node.nodeValue.trim().slice(0, 40) });
    }
    const undersized = [];
    for (const el of document.querySelectorAll('button,[role="button"],select,input:not([type="hidden"]),summary')) {
      if (!visible(el) || el.disabled) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 44 || r.height < 44) undersized.push({ id: el.id, cls: String(el.className || ''), w: +r.width.toFixed(1), h: +r.height.toFixed(1), text: (el.textContent || el.value || '').trim().slice(0, 24) });
    }
    const tinyIcons = [];
    for (const el of document.querySelectorAll('svg.ic,.tool-icon')) {
      if (!visible(el)) continue;
      const r = el.getBoundingClientRect();
      const cluster = !!el.closest('#chartToolbar, #chartToolRail');
      const floor = cluster ? 24 : 20;
      if (r.width < floor || r.height < floor) tinyIcons.push({ id: el.parentElement && el.parentElement.id, w: +r.width.toFixed(1), h: +r.height.toFixed(1), floor });
    }
    return { glyphText, undersized, tinyIcons, icons: document.querySelectorAll('svg.ic').length,
      pageDots: [...document.querySelectorAll('.pdot')].map(el => {
        const r = el.getBoundingClientRect();
        const hits = [...document.querySelectorAll('header *')].filter(o => o !== el && !el.contains(o) && !o.contains(el) && visible(o))
          .filter(o => { const q = o.getBoundingClientRect(); return q.left < r.right && q.right > r.left && q.top < r.bottom && q.bottom > r.top; })
          .map(o => o.id || String(o.className));
        return { x: +r.x.toFixed(1), w: +r.width.toFixed(1), overlaps: hits };
      }) };
  }, ICON_GLYPHS.source);

  // Every page, not just the one in view: the energy sheet's disclosure toggle
  // and the anchor-watch sliders are controls too, and they sit on panels the
  // chart page never shows. Off-screen pages still have a box, so this catches
  // a 20 px summary line that the on-screen audit cannot see.
  const panelTargets = await page.evaluate(() => {
    const small = [];
    for (const el of document.querySelectorAll('button,select,summary,input:not([type="hidden"]):not([type="checkbox"])')) {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height || el.closest('[hidden]')) continue;
      if (r.width < 44 || r.height < 44) small.push({ tag: el.tagName, id: el.id, cls: String(el.className), w: +r.width.toFixed(1), h: +r.height.toFixed(1), text: (el.textContent || '').trim().slice(0, 24) });
    }
    return small;
  });
  assert.deepEqual(panelTargets, [], 'range inputs and disclosure toggles are 44 px targets on every page');

  if (process.env.PALOMA_PROOF_DIR) {
    await fs.mkdir(process.env.PALOMA_PROOF_DIR, { recursive: true });
    await fs.writeFile(path.join(process.env.PALOMA_PROOF_DIR, 'chrome-audit-' + layout + '.json'), JSON.stringify(report, null, 2));
    await page.screenshot({ path: path.join(process.env.PALOMA_PROOF_DIR, 'chrome-' + layout + '.png') });
  }
  assert.deepEqual(report.glyphText, [], 'no font glyph stands in for an icon');
  assert.deepEqual(report.undersized, [], 'every visible control is at least 44x44');
  assert.deepEqual(report.tinyIcons, [], 'no drawn icon is below its 20/24 px floor');
  assert.ok(report.icons > 10, 'the drawn icon family is actually in the chrome');
  const dots = report.pageDots.filter(d => d.w > 0);
  if (dots.length) {
    assert.equal(dots.length, 3, 'all three page dots are in the header');
    for (const dot of dots) {
      assert.ok(dot.w >= 44, 'page dot hit area is 44 px wide');
      assert.deepEqual(dot.overlaps, [], 'a page dot never lands on another header control');
    }
  }
  if (process.env.PALOMA_PROOF_DIR && dots.length) {
    for (const [index, name] of [[1, 'energy'], [2, 'vessel']]) {
      await page.locator('.pdot').nth(index).click();
      await page.waitForTimeout(400);
      await page.screenshot({ path: path.join(process.env.PALOMA_PROOF_DIR, 'chrome-' + layout + '-' + name + '.png') });
    }
  }
});

test('isobars overlay draws labelled 4 hPa bands, one real low, and toggles without repainting the field', async t => {
  const { page } = await setup(t,{viewport:{width:1024,height:768}});
  await page.waitForSelector('#boatG[data-position="fresh"]');
  await page.locator('#gaugeBtn').click();
  await page.waitForSelector('#primaryRaster[data-renderer="maplibre"][data-coverage="complete"]');
  await openChartTools(page);
  await page.getByRole('button',{name:'Weather',exact:true}).click();
  const drawer = page.locator('.weather-drawer');
  await drawer.locator('[role=status]').filter({hasText:'Simulated colors'}).waitFor();
  // Point the drawer at a feed whose pressure grid carries one closed low,
  // sized to the chart's actual view so the fixture is zoom-independent.
  await page.waitForFunction(()=>window.PalomaWeather?.field?.().bounds);
  const view = await page.evaluate(()=>window.PalomaWeather.field().bounds);
  const [vw,vs,ve,vn] = view;
  const box = [vw+(ve-vw)*.05, vs+(vn-vs)*.05, ve-(ve-vw)*.05, vn-(vn-vs)*.05];
  const query = ['w','s','e','n'].map((key,index)=>key+'='+box[index]).join('&');
  await drawer.getByRole('button',{name:'Feed',exact:true}).click();
  await drawer.getByLabel('Weather manifest URL').fill('/weather/isobars.json?'+query);
  await drawer.getByRole('button',{name:'Load feed',exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('.weather-drawer')?.textContent?.includes('Isobar fixture provider'),null,{timeout:5000});
  // Isobars are a switch in the layer sheet and on by default (14-layers).
  await page.waitForFunction(()=>Number(document.querySelector('.weather-drawer')?.dataset.isobarlabels||0)>0,null,{timeout:5000});
  const read = () => page.evaluate(()=>{
    const data = document.querySelector('.weather-drawer')?.dataset ?? {};
    return {levels:Number(data.isobarlevels||0),labels:Number(data.isobarlabels||0),centres:Number(data.isobarcentres||0),values:(data.isobarvalues||'').split(',').filter(Boolean)};
  });
  const drawn = await read();
  assert.ok(drawn.levels >= 6, 'at least six 4 hPa bands are drawn, got '+drawn.levels);
  assert.ok(drawn.labels >= 4, 'the bands carry labels, got '+drawn.labels);
  assert.equal(drawn.centres, 1, 'exactly one centre marker for the single closed low');
  assert.ok(drawn.values.length >= 4, 'labels are hPa values');
  assert.ok(drawn.values.every(value=>Number(value) % 4 === 0), 'labels sit on 4 hPa intervals: '+drawn.values.join(','));

  // Count raster uploads so a field repaint caused by the toggle is visible.
  await page.evaluate(()=>{
    window.__weatherPuts = 0;
    const original = CanvasRenderingContext2D.prototype.putImageData;
    CanvasRenderingContext2D.prototype.putImageData = function(...args){ window.__weatherPuts++; return original.apply(this,args); };
  });
  await page.waitForTimeout(350);
  const baseline = await page.evaluate(()=>window.__weatherPuts);
  const toggleIsobars = async () => {
    await page.locator('#weatherLayersBtn').click();
    await page.waitForSelector('#weatherLayerSheet:not([hidden])');
    await page.locator('#weatherLayerSheet .weather-ov[data-overlay="isobars"]').click();
    await page.locator('#weatherLayerSheet .weather-sheet-done').click();
  };
  await toggleIsobars();
  await page.waitForFunction(()=>document.querySelector('.weather-drawer')?.dataset.isobars===undefined);
  const started = Date.now();
  await toggleIsobars();
  await page.waitForFunction(()=>document.querySelector('.weather-drawer')?.dataset.isobars==='on',null,{timeout:2000});
  const enabled = Date.now() - started;
  const after = await page.evaluate(()=>window.__weatherPuts);
  assert.equal(after, baseline, 'toggling isobars leaves the field raster untouched');
  assert.ok(enabled <= 1000, 'isobars appear within 1 s of enabling, took '+enabled+' ms');
  await page.screenshot({path:(process.env.WX3_EVIDENCE||path.join(process.cwd(),'weather-isobars-1024.png')).replace(/\.png$/,'-drawer.png')});
  // Capture the chart itself without the drawer covering the middle of the view.
  await page.evaluate(()=>{const panel=document.querySelector('.weather-drawer');if(panel instanceof HTMLElement)panel.style.display='none'});
  await page.waitForTimeout(250);
  await page.screenshot({path:process.env.WX3_EVIDENCE||path.join(process.cwd(),'weather-isobars-1024.png')});
  await page.evaluate(()=>{const panel=document.querySelector('.weather-drawer');if(panel instanceof HTMLElement)panel.style.display=''});
  await drawer.getByRole('button',{name:'Close',exact:true}).click();
});
test('instrument labels sit on the 12 px floor and their cards grow instead of clipping', async t => {
  const { page } = await setup(t, { webgl: false, enabledItems: ['battery', 'solar', 'climate', 'energy'] });
  await page.waitForSelector('#primaryChartUnavailable');
  const shots = process.env.PALOMA_UI_SCREENSHOTS;
  // Every label that names a reading is 12 px or larger; the numbers, units and
  // the axis annotations inside the mini charts keep their own sizes.
  const labels = () => page.evaluate(() => [...document.querySelectorAll('#gaugesCol .lbl')]
    .filter(el => el.getBoundingClientRect().height > 0)
    .map(el => ({ text: el.textContent.trim().slice(0, 28), px: parseFloat(getComputedStyle(el).fontSize) })));
  const fit = () => page.evaluate(() => {
    // The fixture vessel has no battery, solar or climate sensors, so those
    // cards would render em dashes and never reach the width a real reading
    // needs. Write representative values in, then measure in this same task so
    // the instrument renderer cannot overwrite them mid-measure.
    const write = (id, text) => { const el = document.getElementById(id); if (el) el.textContent = text; };
    write('voltTxt', '26.8'); write('ampsTxt', '+0.0');
    write('itempTxt', '29.6'); write('humTxt', '76');
    write('otempTxt', '28.2'); write('ohumTxt', '84');
    const rail = document.getElementById('gaugesCol');
    const cards = [...rail.querySelectorAll('.card')].map(card => ({
      id: card.id, over: card.scrollHeight - card.clientHeight,
      // 12 px labels can push a number past the card's right edge, where the
      // card box then paints it clipped; horizontal overflow is the tell.
      ox: card.scrollWidth - card.clientWidth }));
    const rows = [...document.getElementById('windCard').querySelectorAll('.grow')]
      .map(el => { const r = el.getBoundingClientRect(); return { top: r.top, bottom: r.bottom }; });
    const overlap = rows.some((row, i) => i && row.top < rows[i - 1].bottom - .5);
    const railBox = rail.getBoundingClientRect(), pageBox = rail.parentElement.getBoundingClientRect();
    // A phone page scrolls, so the rail may sit below the fold; what must never
    // happen is the rail spilling past the page's own scrollable extent.
    const outside = railBox.bottom - (pageBox.top + Math.max(rail.parentElement.clientHeight, rail.parentElement.scrollHeight)) - 1;
    return { cards, overlap, scroll: rail.scrollHeight - rail.clientHeight, outside };
  });
  // This fixture has no anchor API, so the degraded band stands at the top by
  // design; the rail geometry below is what the assertion calls "the band down",
  // so take the band out of the layout for the measurement.
  await page.evaluate(() => { document.getElementById('anchorBand').hidden = true; });
  for (const [width, height] of [[1024, 768], [390, 844]]) {
    await page.setViewportSize({ width, height });
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
    if (width < 600 && !(await page.locator('#gaugesCol').isVisible())) {
      await page.evaluate(() => document.getElementById('chartCompactBtn').click());
      await page.waitForFunction(() => document.getElementById('chartPage').dataset.chartLayout === 'compact');
      await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
    }
    for (const night of [false, true]) {
      await page.evaluate(v => document.getElementById('app').classList.toggle('night', v), night);
      await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
      const small = (await labels()).filter(label => label.px < 12);
      assert.deepEqual(small, [], `instrument labels below 12 px at ${width}x${height}`);
      const state = await fit();
      assert.ok(state.cards.every(card => card.over <= 2 && card.ox <= 1),
        `cards fit their contents at ${width}x${height}: ${JSON.stringify(state.cards)}`);
      assert.equal(state.overlap, false, `wind card rows do not overlap at ${width}x${height}`);
      assert.ok(state.outside <= 1, `rail stays inside the page at ${width}x${height}`);
      if (width === 1024) assert.ok(state.scroll <= 2,
        `instrument rail fits 1024x768 with the band down: ${state.scroll} px over ${JSON.stringify(state.cards)}`);
      if (shots)
        await page.screenshot({ path: path.join(shots, 'instruments-' + width + (night ? '-night' : '-day') + '.png'), animations: 'disabled' });
    }
    await page.evaluate(() => document.getElementById('app').classList.remove('night'));
  }
  // At anchor the alarm band is up and costs the rail height. The cards must still
  // lay out as rows that grow (nothing clipped per card); the rail scrolls if the
  // viewport cannot hold all five at 12 px.
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.evaluate(() => {
    document.getElementById('anchorBand').hidden = false;
    const chip = document.getElementById('alarmChip');
    const show = () => { chip.hidden = false; chip.textContent = 'ANCHOR ALARM'; };
    new MutationObserver(() => { if (chip.hidden) show(); }).observe(chip, { attributeFilter: ['hidden'] });
    show();
  });
  await page.waitForFunction(() => document.getElementById('anchorBand').getBoundingClientRect().height > 0);
  await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
  const bandUp = await fit();
  assert.ok(bandUp.cards.every(card => card.over <= 2 && card.ox <= 1), 'cards fit their contents with the alarm band up');
  assert.ok(bandUp.outside <= 1, 'rail box stays inside the page with the alarm band up');
  assert.deepEqual((await labels()).filter(label => label.px < 12), []);
});

// 12-r4's rail, assembled and audited on the live page at 1024x768: exactly the
// six design cards in the design's order (TRUE WIND; DEPTH + COURSE as the 2-up
// pair; POWER; CLIMATE; NEXT WAYPOINT), nothing of the old rail left behind, and
// every text node drawn in the rail's own type — no Silkscreen, no Arial
// fallback, nothing under the 10 px floor. The three cards the design gives a
// 24 h line have one; the three it draws without one keep it that way.
test('the assembled rail is 12-r4: six cards in order, no Silkscreen, no Arial, nothing under 10 px', async t => {
  const shots = process.env.PALOMA_UI_SCREENSHOTS;
  const app = await setup(t, { webgl: false, viewport: { width: 1024, height: 768 },
    enabledItems: ['battery', 'solar', 'climate', 'energy'] });
  const { page } = app;
  await page.waitForSelector('#primaryChartUnavailable');
  await page.evaluate(() => { document.getElementById('anchorBand').hidden = true; });

  // A target for NEXT WAYPOINT, one mile off the bow, so the card prints a real
  // distance/bearing rather than its no-route placeholder — and 25 hours of the
  // boat's own hourly buckets, so the three 24 h lines draw the way they do once
  // the rail has been running, instead of on an empty first hour.
  await page.evaluate(() => {
    const key = 'aw.shared.cfg';
    const cfg = JSON.parse(localStorage.getItem(key) || '{}');
    cfg.mark = { lat: 9.4010, lon: -79.9420 };
    localStorage.setItem(key, JSON.stringify(cfg));
    const buckets = {};
    const nowHour = Math.floor(Date.now() / 3600000);
    for (let h = nowHour - 24; h <= nowHour; h++) {
      const phase = ((h % 24) + 24) % 24;
      const gust = 12 + 5 * Math.sin(phase / 24 * Math.PI * 2 - 1.2) + (phase % 3);
      const depth = 6.2 + 0.45 * Math.sin(phase / 6);
      const sog = 0.9 + 0.5 * Math.sin(phase / 24 * Math.PI * 2);
      buckets[h] = { g: gust, sx: Math.sin(5.86) * gust, sy: Math.cos(5.86) * gust, n: 12,
        ds: depth * 12, dn: 12, ps: sog * 12, pn: 12 };
    }
    localStorage.setItem('aw.shared.hr', JSON.stringify(buckets));
  });

  // The POWER card's footer is projected from the boat's record, so serve the
  // same history fixture the POWER card test uses.
  const profile = JSON.parse(await fs.readFile(path.join(root, 'boat.default.json')));
  const signals = Object.assign({}, ...Object.values(profile.items).map(item => item.signals));
  await page.route('**/signalk/v2/api/history/values**', route => {
    const to = Date.now(), step = 300000, from = to - 8 * 86400000;
    const values = [
      { path: signals.soc.path, method: 'average', $source: sounder },
      { path: signals.power.path, method: 'average', $source: sounder },
      { path: signals.loadW.path, method: 'average' },
      { path: signals.inverterW.path, method: 'average' },
      { path: signals.solarW.path, method: 'average' },
    ];
    const socAt = hour => hour >= 7 && hour < 17 ? 0.60 + (hour - 7) / 10 * 0.39
      : hour >= 17 && hour < 19 ? 0.99
      : 0.99 - ((hour >= 19 ? hour - 19 : hour + 5) / 12) * 0.39;
    const data = [];
    for (let stamp = from - from % step; stamp <= to; stamp += step) {
      const hour = (stamp / 3600000 % 24 + 24 - 5) % 24;
      const sun = hour > 7 && hour < 18;
      data.push([new Date(stamp).toISOString(), socAt(hour), sun ? 900 : -110, sun ? 320 : 120, 0,
        sun ? 1600 * Math.sin((hour - 7) / 11 * Math.PI) : 0]);
    }
    route.fulfill({ json: { values, data } });
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForSelector('#primaryChartUnavailable');

  // The band is measured out of the rail's height (the design's band-down case)
  // and taken out of the captures with display:none, which the 1 Hz render does
  // not rewrite — the fixture has no anchor API, so it would only show its own
  // "waiting for position" degraded state.
  const standDown = async () => {
    await page.evaluate(() => {
      const band = document.getElementById('anchorBand');
      band.hidden = true; band.style.display = 'none';
    });
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
  };
  await standDown();

  const read = values => app.delta(4, sounder, 0, Object.entries(values).map(([key, value]) =>
    ({ path: signals[key].path, value })));
  const feed = () => read({ windSpd: 9.3, windAng: -0.73, trueWind: 7.2, trueWindAngle: -0.73, trueWindDirection: 5.86,
    hdg: 0, cog: 3.735, sog: 1.03, soc: 1, shuntPower: 0, epochSoc: 1, volt: 28, amps: -2.1, power: -59,
    solarW: 0, solarA: 0, otemp: 298.25, wtemp: 302.95, ohum: 0.78 });
  const settle = async () => {
    await page.waitForFunction(() => document.querySelector('#socTxt').textContent === '100');
    await page.waitForFunction(() => document.getElementById('wpDistTxt').textContent !== '—');
    await page.waitForFunction(() => document.querySelector('#depthTxt').textContent === '4.0');
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
  };
  feed();
  await settle();

  const audit = () => page.evaluate(() => {
    const rail = document.getElementById('gaugesCol');
    const cards = [...rail.querySelectorAll('.card')];
    const textEls = [...rail.querySelectorAll('*')]
      .filter(el => [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()));
    const family = el => getComputedStyle(el).fontFamily || '';
    const brief = el => ({ sel: el.id ? '#' + el.id : el.className && typeof el.className === 'string' ? '.' + el.className.split(' ')[0] : el.tagName,
      text: el.textContent.trim().slice(0, 24), px: parseFloat(getComputedStyle(el).fontSize) });
    const heads = cards.map(card => {
      const head = card.querySelector('.rail-head, .r-head, .pw-top');
      if (!head) return null;
      const style = getComputedStyle(head);
      const line = parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.2;
      return { id: card.id, lines: Math.round(head.getBoundingClientRect().height / line),
        headOver: head.scrollWidth - head.clientWidth };
    });
    const sparks = {};
    for (const card of cards) sparks[card.id] = card.querySelectorAll('.rail-spark').length;
    return {
      order: cards.map(card => card.id),
      railFamily: family(rail),
      silkscreen: textEls.filter(el => /Silkscreen/i.test(family(el))).map(brief),
      arial: textEls.filter(el => /arial/i.test(family(el))).map(brief),
      faces: [...new Set(textEls.map(el => family(el).split(',')[0].replace(/["']/g, '')))],
      under10: textEls.filter(el => parseFloat(getComputedStyle(el).fontSize) < 10).map(brief),
      sparks,
      heads: heads.filter(Boolean),
      cards: cards.map(card => ({ id: card.id, over: card.scrollHeight - card.clientHeight,
        ox: card.scrollWidth - card.clientWidth })),
      scroll: rail.scrollHeight - rail.clientHeight,
    };
  });

  const seen = {};
  for (const theme of ['day', 'night']) {
    // Switch the app's own theme setting, not the class: the 1 Hz render owns
    // the class and would put it straight back. The reload that applies it also
    // clears the live deltas, so feed them again before measuring.
    await page.evaluate(th => {
      const key = 'aw.shared.cfg';
      const cfg = JSON.parse(localStorage.getItem(key) || '{}');
      cfg.theme = th; localStorage.setItem(key, JSON.stringify(cfg));
    }, theme);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.evaluate(() => document.fonts.ready);
    await page.waitForSelector('#primaryChartUnavailable');
    await standDown();
    feed();
    await settle();
    await page.waitForFunction(th => document.getElementById('app').classList.contains('night') === (th === 'night'), theme);
    const state = await audit();
    seen[theme] = state;
    assert.deepEqual(state.order, ['windCard', 'depthCard', 'courseCard', 'powerCard', 'climateCard', 'waypointCard'],
      `rail is 12-r4's six cards in the design's order (${theme})`);
    assert.match(state.railFamily, /Space Grotesk/, 'rail carries the grotesk face');
    assert.deepEqual(state.silkscreen, [], `no Silkscreen in the rail (${theme})`);
    assert.deepEqual(state.arial, [], `no Arial fallback in the rail (${theme})`);
    assert.ok(state.faces.every(face => /^(Space Grotesk|Chivo Mono)$/.test(face)),
      `rail text is drawn in the rail's own faces, never a system fallback: ${state.faces.join(', ')}`);
    assert.deepEqual(state.under10, [], `no rail text under 10 px (${theme})`);
    assert.deepEqual(state.sparks, { windCard: 1, depthCard: 1, courseCard: 1, powerCard: 0, climateCard: 0, waypointCard: 0 },
      'a 24 h line on exactly the cards 12-r4 draws one on');
    for (const head of state.heads) {
      assert.equal(head.lines, 1, `the ${head.id} header is one line`);
      assert.ok(head.headOver <= 1, `the ${head.id} header does not overflow`);
    }
    assert.ok(state.cards.every(card => card.over <= 2 && card.ox <= 1),
      `every rail card fits its box: ${JSON.stringify(state.cards)}`);
    if (shots) {
      await page.screenshot({ path: path.join(shots, `rail-assembled-1024-${theme}.png`), animations: 'disabled' });
      await page.locator('#gaugesCol').screenshot({ path: path.join(shots, `rail-column-1024-${theme}.png`), animations: 'disabled' });
    }
  }
  console.log('RAIL-AUDIT ' + JSON.stringify(seen));

  // The anchor band above the rail is not part of the rail, but it shares the
  // same column height: report what it costs so the fit claim is honest.
  await page.evaluate(() => {
    const band = document.getElementById('anchorBand');
    band.style.display = ''; band.hidden = false;
  });
  await page.waitForTimeout(1200);
  const bandUp = await page.evaluate(() => {
    const rail = document.getElementById('gaugesCol');
    return { scroll: rail.scrollHeight - rail.clientHeight,
      band: Math.round(document.getElementById('anchorBand').getBoundingClientRect().height) };
  });
  console.log('RAIL-AUDIT-BAND-UP ' + JSON.stringify(bandUp));
});

test('design tokens hold: day by default, one grotesk, no pixel font, nothing under 10 px', async t => {
  const { page } = await setup(t, { webgl: false, enabledItems: ['battery', 'solar', 'climate', 'energy'] });
  await page.waitForSelector('#primaryChartUnavailable');
  await page.waitForFunction(() => !document.getElementById('app').classList.contains('night'));
  const audit = () => page.evaluate(() => {
    const out = { night: document.getElementById('app').classList.contains('night'), small: [], arial: [], pixel: [], families: {} };
    for (const el of document.querySelectorAll('body *')) {
      const own = [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim());
      const r = el.getBoundingClientRect();
      if (!own || r.width < 1 || r.height < 1) continue;
      const cs = getComputedStyle(el);
      const text = el.textContent.trim().slice(0, 24);
      if (parseFloat(cs.fontSize) < 10) out.small.push({ text, px: cs.fontSize });
      if (/silkscreen/i.test(cs.fontFamily)) out.pixel.push(text);
      if (/arial/i.test(cs.fontFamily)) out.arial.push({ text, family: cs.fontFamily });
      out.families[cs.fontFamily] = (out.families[cs.fontFamily] || 0) + 1;
    }
    // Form controls carry their value in the UA font unless the sheet says otherwise.
    for (const el of document.querySelectorAll('input,select,textarea,button')) {
      const family = getComputedStyle(el).fontFamily;
      if (/arial/i.test(family)) out.arial.push({ text: el.id || el.tagName, family });
    }
    return out;
  });
  const raf = () => page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
  for (const [width, height] of [[1024, 768], [390, 844]]) {
    await page.setViewportSize({ width, height });
    await raf();
    for (const night of [false, true]) {
      if (night) await page.evaluate(() => document.getElementById('app').classList.add('night'));
      await raf();
      const state = await audit();
      const where = `${width}x${height} ${night ? 'night' : 'day'}`;
      assert.equal(state.night, night, `theme state at ${where}`);
      assert.deepEqual(state.small, [], `no visible text under 10 px at ${where}`);
      assert.deepEqual(state.pixel, [], `no Silkscreen text at ${where}`);
      assert.deepEqual(state.arial, [], `no Arial text at ${where}`);
      assert.ok(Object.keys(state.families).some(f => /Space Grotesk/.test(f)), `grotesk in use at ${where}`);
      assert.ok(Object.keys(state.families).some(f => /Chivo Mono/.test(f)), `mono in use at ${where}`);
    }
    await page.evaluate(() => document.getElementById('app').classList.remove('night'));
  }
});

// POWER is one card, as 12-r4 draws it: SOC numeral, solar watts, the bar, the
// bank's volts/amps, tonight's draw and the sunrise/fridge footer. The old
// HOUSE BATTERY and SOLAR cards are gone, and nothing on this card is drawn in
// a pixel face, in Arial, or below the rail's 10 px floor.
test('the POWER card is the design card and its bar tracks SOC from 0 to 100', async t => {
  // The energy item is enabled because the overnight projection reads the DC
  // load history, which only that item binds.
  const app = await setup(t, { webgl: false, enabledItems: ['battery', 'solar', 'energy'] });
  const { page } = app;
  const shots = process.env.PALOMA_UI_SCREENSHOTS || process.cwd();
  await page.waitForSelector('#primaryChartUnavailable');
  const profile = JSON.parse(await fs.readFile(path.join(root, 'boat.default.json')));
  const signals = Object.assign({}, ...Object.values(profile.items).map(item => item.signals));
  const sample = (key, value) => ({ path: signals[key].path, value });
  const feed = values => app.delta(4, sounder, 0, Object.entries(values).map(([key, value]) => sample(key, value)));
  const raf = () => page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));

  // The footer is projected from the boat's record, so serve the history the
  // Pi's signalk-to-influxdb2 endpoint returns: eight days of SOC, bank power,
  // DC load and solar, with the bank falling from 23:00 to 07:00 every night.
  // Installing it before the first boot exercises the real path end to end:
  // the card projects without the energy page ever being opened.
  await page.route('**/signalk/v2/api/history/values**', route => {
    const to = Date.now(), step = 300000, from = to - 8 * 86400000;
    // The history columns must carry the same $source the live deltas do, or
    // histQuery drops them as a different sensor.
    const values = [
      { path: signals.soc.path, method: 'average', $source: sounder },
      { path: signals.power.path, method: 'average', $source: sounder },
      { path: signals.loadW.path, method: 'average' },
      { path: signals.inverterW.path, method: 'average' },
      { path: signals.solarW.path, method: 'average' },
    ];
    const socAt = hour => hour >= 7 && hour < 17 ? 0.60 + (hour - 7) / 10 * 0.39
      : hour >= 17 && hour < 19 ? 0.99
      : 0.99 - ((hour >= 19 ? hour - 19 : hour + 5) / 12) * 0.39;
    const data = [];
    for (let stamp = from - from % step; stamp <= to; stamp += step) {
      const hour = (stamp / 3600000 % 24 + 24 - 5) % 24;   // America/Panama is UTC-5
      const sun = hour > 7 && hour < 18;
      data.push([new Date(stamp).toISOString(), socAt(hour), sun ? 900 : -110, sun ? 320 : 120, 0,
        sun ? 1600 * Math.sin((hour - 7) / 11 * Math.PI) : 0]);
    }
    route.fulfill({ json: { values, data } });
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForSelector('#primaryChartUnavailable');

  // Exactly one power card, and no solar card anywhere in the rail.
  assert.equal(await page.locator('#gaugesCol #powerCard').count(), 1, 'one POWER card');
  assert.equal(await page.locator('#gaugesCol [data-instrument="solar"]').count(), 0, 'no SOLAR card');
  assert.equal(await page.locator('#gaugesCol [data-instrument="battery"]').count(), 0, 'no HOUSE BATTERY card');
  assert.equal(await page.locator('#gaugesCol .card').count(), 6, 'wind, depth, course, power, climate, waypoint');

  // The design's field set, in the design's order, with real readings.
  // houseSoc needs both the shunt's SOC and its power fresh, so feed both.
  const read = (soc, amps, solarW) => feed({ soc, shuntPower: 0, epochSoc: soc, volt: 28, amps, power: -59, solarW, solarA: 0 });
  read(1, -2.1, 0);
  await page.waitForFunction(() => document.querySelector('#socTxt').textContent === '100');
  const fields = await page.locator('#powerCard').innerText();
  for (const part of ['POWER', 'BATTERY', '100', 'SOLAR', '0 W', '28.0', '-2.1', 'Ah tonight', 'est. sunrise', 'fridge'])
    assert.ok(fields.replace(/\s+/g, ' ').includes(part), 'POWER card shows ' + part + ' — got: ' + fields.replace(/\s+/g, ' '));
  assert.equal(await page.locator('#totW').textContent(), '0');

  // Bar geometry at 0 %, a mid value and 100 %: the fill is the SOC, not a
  // decorative constant.
  const barShare = () => page.evaluate(() => {
    const track = document.querySelector('#powerCard .pw-track').getBoundingClientRect();
    const fill = document.getElementById('socBar').getBoundingClientRect();
    return track.width > 0 ? fill.width / track.width : -1;
  });
  const cases = [[1, 1], [0.55, 0.55], [0, 0]];
  for (const [soc, expected] of cases) {
    read(soc, soc === 0 ? -2.1 : 6.4, 0);
    await page.waitForFunction(v => document.querySelector('#socTxt').textContent === v, String(Math.round(soc * 100)));
    await raf();
    // The fill animates (600 ms), so measure after it settles — a mid-flight
    // width would only prove the transition, not the geometry.
    await page.waitForTimeout(800);
    const share = await barShare();
    assert.ok(Math.abs(share - expected) < 0.02, `bar at ${expected * 100}% is ${(share * 100).toFixed(1)}% wide`);
    const aria = await page.locator('#powerCard .pw-track').getAttribute('aria-valuenow');
    assert.equal(aria, String(Math.round(soc * 100)), 'bar reports SOC to assistive tech');
  }

  // No pixel face, no Arial fallback, nothing under the 10 px floor, and every
  // rail type role resolves through the token set.
  const type = await page.evaluate(() => {
    const card = document.getElementById('powerCard');
    const out = { small: [], pixel: [], arial: [], sizes: {} };
    for (const el of card.querySelectorAll('*')) {
      const own = [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim());
      if (!own || !el.getBoundingClientRect().height) continue;
      const cs = getComputedStyle(el);
      const text = el.textContent.trim().slice(0, 20);
      if (parseFloat(cs.fontSize) < 10) out.small.push({ text, px: cs.fontSize });
      if (/silkscreen/i.test(cs.fontFamily)) out.pixel.push(text);
      if (/arial/i.test(cs.fontFamily)) out.arial.push({ text, family: cs.fontFamily });
      out.sizes[text] = { px: cs.fontSize, family: cs.fontFamily };
    }
    return out;
  });
  assert.deepEqual(type.small, [], 'no POWER card text under 10 px');
  assert.deepEqual(type.pixel, [], 'no Silkscreen in the POWER card');
  assert.deepEqual(type.arial, [], 'no Arial fallback in the POWER card');
  assert.ok(Object.entries(type.sizes).every(([, s]) => /Space Grotesk|Chivo Mono/.test(s.family)),
    'every POWER card text node uses a rail face: ' + JSON.stringify(type.sizes));
  const numeral = await page.locator('#socTxt').evaluate(el => parseFloat(getComputedStyle(el).fontSize));
  assert.ok(numeral >= 44 && numeral <= 56, `SOC numeral is ${numeral} px, the design's 44-56 px role`);

  // The card has to fit its box: nothing clipped to the right, and the two
  // halves of a line never paint over each other.
  const geometry = await page.evaluate(() => {
    const card = document.getElementById('powerCard');
    const overlap = [...card.querySelectorAll('.pw-line, .pw-foot')].some(row => {
      const kids = [...row.children].map(el => el.getBoundingClientRect());
      return kids.length > 1 && kids[0].right > kids[1].left + .5 && Math.abs(kids[0].top - kids[1].top) < 4;
    });
    return { ox: card.scrollWidth - card.clientWidth, over: overlap, width: card.clientWidth, text: card.innerText.replace(/\s+/g, ' ') };
  });
  assert.ok(geometry.ox <= 1, 'no horizontal clipping in the POWER card: ' + JSON.stringify(geometry));
  assert.equal(geometry.over, false, 'POWER card rows do not overlap: ' + JSON.stringify(geometry));

  // Evidence: the live card, now carrying the record-backed projections.
  read(1, -2.1, 0);
  await page.waitForFunction(() => document.querySelector('#socTxt').textContent === '100');
  await page.waitForFunction(() => /[0-9]+ Ah tonight/.test(document.getElementById('powerCard').innerText), null, { timeout: 20000 });
  await raf();
  const projected = (await page.locator('#powerCard').innerText()).replace(/\s+/g, ' ');
  // 120 W of night load at the bank's 28 V is ~34 Ah; the record's night drop is
  // 26 points, so 100 % now projects 74 % at sunrise.
  assert.match(projected, /\b3[0-9] Ah tonight/, 'tonight draw is projected from the record: ' + projected);
  assert.match(projected, /est\. sunrise 7[0-9] %/, 'sunrise SOC is projected from the record: ' + projected);
  assert.match(projected, /fridge — A/, 'an unmeasured fridge draw stays an em dash: ' + projected);
  await page.locator('#powerCard').screenshot({ path: path.join(shots, 'power-card-1024.png'), animations: 'disabled' });
  await page.locator('#gaugesCol').screenshot({ path: path.join(shots, 'power-card-rail-1024.png'), animations: 'disabled' });
});

