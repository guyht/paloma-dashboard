// Route/waypoint nameplates: they are OUR overlays, so they must not read as
// charted features and must never stack on each other. Every claim here is a
// measured rect: type size, one line, an opaque plate, zero intersections, and
// a single name on the phone.
// Run after npm run build. This proof blocks all non-local access.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { chromium, webkit } from 'playwright';

const root = path.resolve('public');
const identity = 'vessels.urn:mrn:signalk:uuid:route-labels-fixture';
const position = { latitude: 9.38, longitude: -79.95 };

// Four routes whose first point sits inside the default 5 NM view, spread far
// enough apart that all four can be placed — that is what makes "no two plates
// intersect" a real assertion instead of a one-label tautology.
// Offsets in metres, because the default helm view is a few hundred metres
// across: the four anchors then sit tens to hundreds of pixels apart, which is
// the only way "no two plates intersect" is a real assertion.
const m2lat = m => m / 111320;
const m2lon = m => m / (111320 * Math.cos(position.latitude * Math.PI / 180));
const near = (mLat, mLon) => [[position.longitude + m2lon(mLon), position.latitude + m2lat(mLat)],
  [position.longitude + m2lon(mLon + 9), position.latitude + m2lat(mLat + 9)]];
const routes = {
  'r-shelter-linton': { name: 'PA Shelter Bay to Linton', feature: { type: 'Feature',
    geometry: { type: 'LineString', coordinates: near(12, 30) } } },
  'r-linton-sanblas': { name: 'PA Linton to San Blas', feature: { type: 'Feature',
    geometry: { type: 'LineString', coordinates: near(-16, 16) } } },
  'r-banedup-linton': { name: 'Banedup to Linton', feature: { type: 'Feature',
    geometry: { type: 'LineString', coordinates: near(26, -26) } } },
  'r-green-nargana': { name: 'Green Island to Nargana with a deliberately long name', feature: { type: 'Feature',
    geometry: { type: 'LineString', coordinates: near(-30, -34) } } }
};
const waypoints = {
  'w-coco': { name: 'Coco Bandero', feature: { type: 'Feature',
    geometry: { type: 'Point', coordinates: [position.longitude - 0.003, position.latitude + 0.002] } } }
};

const server = http.createServer(async (req, res) => {
  const json = value => res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(value));
  const p = new URL(req.url, 'http://localhost').pathname;
  if (req.method !== 'GET') { res.writeHead(405).end(); return; }
  if (p === '/signalk/v1/api/vessels/self') return json({ navigation: { position: { value: position, timestamp: new Date().toISOString() } } });
  if (p === '/signalk/v2/api/resources/routes') return json(routes);
  if (p === '/signalk/v2/api/resources/waypoints') return json(waypoints);
  if (p.startsWith('/signalk/') || p.startsWith('/plugins/')) { res.writeHead(404).end(); return; }
  try {
    const file = path.resolve(root, '.' + (p === '/' ? '/index.html' : p));
    assert.ok(file.startsWith(root + path.sep));
    const mime = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css' };
    const bytes = await fs.readFile(file);
    res.writeHead(200, { 'Content-Type': mime[path.extname(file)] || 'application/octet-stream' }).end(bytes);
  } catch { if (!res.headersSent) res.writeHead(404); res.end(); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = 'http://127.0.0.1:' + server.address().port;

// Every placed nameplate: its plate rect, its text, the computed type size and
// whether the name is one line (a wrapped label would be taller than its plate).
const plates = page => page.evaluate(() => {
  const out = [];
  for (const g of document.querySelectorAll('#resLabG g.reslab')) {
    const rect = g.querySelector('rect'), text = g.querySelector('text');
    if (!rect || !text) continue;
    const rb = rect.getBoundingClientRect(), tb = text.getBoundingClientRect();
    const cs = getComputedStyle(text), rs = getComputedStyle(rect);
    out.push({
      name: text.textContent, fontSize: parseFloat(cs.fontSize),
      plate: { left: rb.left, top: rb.top, right: rb.right, bottom: rb.bottom, w: rb.width, h: rb.height },
      textH: tb.height, textW: tb.width,
      fill: rs.fill, opacity: parseFloat(rs.fillOpacity), stroke: cs.stroke, paintOrder: cs.paintOrder
    });
  }
  return out;
});

const intersections = list => {
  const hits = [];
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
    const a = list[i].plate, b = list[j].plate;
    const ix = Math.min(a.right, b.right) - Math.max(a.left, b.left);
    const iy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
    if (ix > 0.5 && iy > 0.5) hits.push(list[i].name + ' x ' + list[j].name + ' = ' + ix.toFixed(1) + 'x' + iy.toFixed(1));
  }
  return hits;
};

const settle = page => page.waitForFunction(() => {
  const g = document.getElementById('resLabG');
  const chart = document.getElementById('chartPage');
  return g && g.children.length > 0 && chart && chart.dataset.rail;
});

const checkPlates = async (page, expectedMax) => {
  const list = await plates(page);
  assert.ok(list.length > 0, 'route names are drawn at all');
  assert.ok(list.length <= expectedMax, 'at most ' + expectedMax + ' nameplates: ' + list.length);
  for (const p of list) {
    assert.ok(p.fontSize <= 13 && p.fontSize >= 12, 'nameplate is 12–13 px, not chart-sized: ' + p.name + ' ' + p.fontSize + 'px');
    assert.ok(p.textH <= 18, 'nameplate is a single line: ' + p.name + ' text height ' + p.textH.toFixed(1));
    assert.ok(p.plate.h <= 20, 'the plate hugs one line: ' + p.name + ' ' + p.plate.h.toFixed(1) + 'px');
    assert.ok(p.opacity >= 0.85, 'the plate is near-solid so it reads over any chart: ' + p.name + ' ' + p.opacity);
    assert.ok(p.stroke === 'none', 'no heavy outline that swells the name into a chart symbol: ' + p.name + ' ' + p.stroke);
  }
  assert.deepEqual(intersections(list), [], 'no two nameplates overlap: ' + JSON.stringify(intersections(list)));
  // Our own floating chrome (tool rail, basemap chips, scale bar) must not sit on
  // top of a name either: that reads as a truncated name, which is the bug again.
  const chrome = await page.evaluate(() => ['#chartToolRail', '.map-sources', '#chartScale']
    .flatMap(sel => [...document.querySelectorAll(sel)])
    .filter(el => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && !el.hidden; })
    .map(el => { const r = el.getBoundingClientRect(); return { sel: el.id || el.className,
      left: r.left, top: r.top, right: r.right, bottom: r.bottom }; }));
  for (const p of list) for (const c of chrome) {
    const ix = Math.min(p.plate.right, c.right) - Math.max(p.plate.left, c.left);
    const iy = Math.min(p.plate.bottom, c.bottom) - Math.max(p.plate.top, c.top);
    assert.ok(!(ix > 0 && iy > 0), 'nameplate clear of chart chrome ' + c.sel + ': ' + p.name);
  }
  return list;
};

let browser;
try {
  browser = process.env.PALOMA_BROWSER === 'webkit' ? await webkit.launch() : await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1024, height: 768 }, serviceWorkers: 'block' });
  await context.route(/^https?:/, route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  await context.routeWebSocket('**/*', ws => {
    ws.onMessage(frame => {
      if (JSON.parse(String(frame)).context !== 'vessels.self') return;
      ws.send(JSON.stringify({ self: identity }));
      ws.send(JSON.stringify({ context: identity, updates: [{ timestamp: new Date().toISOString(), $source: 'fixture.gps', values: [{ path: 'navigation.position', value: position }] }] }));
    });
  });
  const page = await context.newPage(), errors = [];
  page.setDefaultTimeout(8000);
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(origin);
  await settle(page);

  // 1024x768: the helm. Several routes in view, several nameplates, none stacked.
  await page.setViewportSize({ width: 1024, height: 768 });
  await settle(page);
  const helm = await checkPlates(page, 4);
  assert.ok(helm.some(p => p.name.endsWith('…')), 'a long route name is truncated with an ellipsis, not wrapped: ' + JSON.stringify(helm.map(p => p.name)));

  // 390x844: the phone. One name, because there is no room to tell two apart.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForFunction(() => document.getElementById('chartPage').dataset.rail === 'off');
  await page.waitForTimeout(600);
  const phone = await checkPlates(page, 1);
  assert.equal(phone.length, 1, 'the phone keeps exactly one nameplate: ' + JSON.stringify(phone.map(p => p.name)));

  assert.deepEqual(errors, []);
  console.log('Route labels: 12 px single-line plates, no outline, near-solid, up to ' + helm.length +
    ' non-intersecting names at 1024x768 and exactly 1 at 390x844.');
} finally {
  await browser?.close();
  server.closeAllConnections();
  await new Promise(resolve => server.close(resolve));
}
