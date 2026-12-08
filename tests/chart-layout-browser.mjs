// Chart chrome geometry: one persistent tool rail from 720 px up, the Tools
// palette only below it, and a map control stack of separate boxes. Every claim
// here is a measured rect, never an eyeball: zero intersections among visible
// controls at 1024x768, 844x390 and 390x844.
// Run after npm run build. This proof blocks all non-local access.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { chromium, webkit } from 'playwright';

const root = path.resolve('public');
const identity = 'vessels.urn:mrn:signalk:uuid:chart-layout-fixture';
const position = { latitude: 9.38, longitude: -79.95 };
const server = http.createServer(async (req,res) => {
  const json = value => res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify(value));
  const p = new URL(req.url,'http://localhost').pathname;
  if (req.method !== 'GET') { res.writeHead(405).end(); return; }
  if (p === '/signalk/v1/api/vessels/self') return json({navigation:{position:{value:position,timestamp:new Date().toISOString()}}});
  if (p.startsWith('/signalk/') || p.startsWith('/plugins/')) { res.writeHead(404).end(); return; }
  try {
    const file = path.resolve(root, '.' + (p === '/' ? '/index.html' : p));
    assert.ok(file.startsWith(root+path.sep));
    const mime = {'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.json':'application/json','.css':'text/css'};
    const bytes = await fs.readFile(file);
    res.writeHead(200,{'Content-Type':mime[path.extname(file)] || 'application/octet-stream'}).end(bytes);
  } catch { if (!res.headersSent) res.writeHead(404); res.end(); }
});
await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
const origin = 'http://127.0.0.1:'+server.address().port;

// Every visible leaf control on the chart page, plus every intersecting pair.
// Containers (a group holding its own buttons) are deliberately not measured:
// one box around three buttons is not an overlap, it is a wrapper. Each box is
// clipped by its scrolling ancestors first, so a tool scrolled out of the rail
// is not counted as sitting on top of the chart.
const audit = page => page.evaluate(() => {
  const shown = el => {
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || cs.pointerEvents === 'none') return false;
    if (el.closest('[hidden]')) return false;
    return el.getClientRects().length > 0;
  };
  const clippedRect = el => {
    const r = el.getBoundingClientRect();
    let box = { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
    for (let p = el.parentElement; p; p = p.parentElement) {
      const cs = getComputedStyle(p);
      if (!/auto|scroll|hidden/.test(cs.overflowY + cs.overflowX)) continue;
      const pr = p.getBoundingClientRect();
      if (!pr.width || !pr.height) continue;
      box = { left: Math.max(box.left, pr.left), top: Math.max(box.top, pr.top),
        right: Math.min(box.right, pr.right), bottom: Math.min(box.bottom, pr.bottom) };
    }
    return box;
  };
  const boxes = [];
  for (const el of document.querySelectorAll('#chartPage button, #chartPage select, #chartPage input')) {
    if (!shown(el)) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) continue;
    const box = clippedRect(el);
    const visible = Math.max(0, box.right - box.left) * Math.max(0, box.bottom - box.top);
    if (visible < r.width * r.height * 0.5) continue;   // mostly scrolled out of view
    boxes.push({ id: el.id || el.tagName.toLowerCase(), x:box.left, y:box.top, right:box.right, bottom:box.bottom,
      w:+r.width.toFixed(1), h:+r.height.toFixed(1), label:(el.textContent || '').trim().slice(0,24) });
  }
  const hits = [];
  for (let i = 0; i < boxes.length; i++) for (let j = i+1; j < boxes.length; j++) {
    const a = boxes[i], b = boxes[j];
    const ix = Math.min(a.right,b.right) - Math.max(a.x,b.x);
    const iy = Math.min(a.bottom,b.bottom) - Math.max(a.y,b.y);
    if (ix > 0.5 && iy > 0.5) hits.push(a.id + ' x ' + b.id + ' = ' + ix.toFixed(1) + 'x' + iy.toFixed(1));
  }
  return { boxes, hits, rail: document.getElementById('chartPage').dataset.rail,
    controls: document.getElementById('chartPage').dataset.controls };
});

// Wait for the layout the viewport implies, not just for any published state: a
// resize publishes data-controls on the next frame, so reading immediately races
// the relayout.
const settle = (page, railed) => page.waitForFunction(expect => {
  const p = document.getElementById('chartPage');
  if (!p || !p.dataset.controls || !p.dataset.rail) return false;
  return expect == null ? true : (p.dataset.rail === 'on') === expect;
}, railed);

let browser;
try {
  browser = process.env.PALOMA_BROWSER === 'webkit' ? await webkit.launch() : await chromium.launch();
  const context = await browser.newContext({ viewport:{width:1024,height:768}, serviceWorkers:'block' });
  await context.route(/^https?:/, route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  await context.routeWebSocket('**/*', ws => {
    ws.onMessage(frame => {
      if (JSON.parse(String(frame)).context !== 'vessels.self') return;
      ws.send(JSON.stringify({self:identity}));
      ws.send(JSON.stringify({context:identity, updates:[{timestamp:new Date().toISOString(), $source:'fixture.gps', values:[{path:'navigation.position', value:position}]}]}));
    });
  });
  const page = await context.newPage(), errors = [];
  page.setDefaultTimeout(8000);
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(origin);
  await settle(page);

  // 1024: the design's helm. Five tools as visible buttons, no disclosure needed.
  await page.setViewportSize({ width:1024, height:768 });
  await settle(page, true);
  let state = await audit(page);
  assert.equal(state.rail, 'on', '1024 carries the tool rail');
  assert.equal(await page.locator('#mobileChartToolsBtn').isVisible(), false, 'no Chart tools disclosure at 1024');
  assert.equal(await page.locator('#chartToolRail').isVisible(), true, 'the rail is on screen');
  for (const name of ['Weather', 'Layers', 'Measure', 'Instruments', 'Gauges']) {
    const button = page.locator('#chartToolRail .tbtn').filter({ hasText: new RegExp('^' + name + '$') });
    assert.equal(await button.count(), 1, 'the rail shows ' + name);
    assert.equal(await button.isVisible(), true, name + ' is visible without opening anything');
    const box = await button.boundingBox();
    assert.ok(box.width >= 44 && box.height >= 44, name + ' meets the 44 px target: ' + JSON.stringify(box));
  }
  assert.deepEqual(state.hits, [], 'no overlapping controls at 1024x768: ' + JSON.stringify(state.hits));

  // The map control stack: four separate boxes, 44 px each, 8 px apart.
  const camera = await page.evaluate(() => ['ctrBtn','zoomOut','zoomIn','chartCompass'].map(id => {
    const el = document.getElementById(id), r = el.getBoundingClientRect(), cs = getComputedStyle(el);
    return { id, x:r.x, y:r.y, w:+r.width.toFixed(1), h:+r.height.toFixed(1), bottom:r.bottom,
      bg:cs.backgroundColor, border:cs.borderTopWidth };
  }));
  for (const box of camera) {
    assert.ok(box.w >= 44 && box.h >= 44, box.id + ' is a 44 px target: ' + JSON.stringify(box));
    assert.notEqual(box.bg, 'rgba(0, 0, 0, 0)', box.id + ' paints its own box, not the group: ' + JSON.stringify(box));
  }
  for (let i = 1; i < camera.length; i++) {
    assert.ok(camera[i].y >= camera[i-1].bottom + 8, camera[i].id + ' keeps an 8 px gap under ' + camera[i-1].id + ': ' + JSON.stringify(camera));
  }
  const group = await page.evaluate(() => {
    const cs = getComputedStyle(document.querySelector('.chart-camera'));
    return { bg: cs.backgroundColor, border: cs.borderTopWidth };
  });
  assert.ok(group.bg === 'rgba(0, 0, 0, 0)' && parseFloat(group.border) === 0,
    'the camera column draws no box of its own: ' + JSON.stringify(group));

  // 844x390: phone landscape. Palette only, one row that does not collide.
  await page.setViewportSize({ width:844, height:390 });
  await settle(page, false);
  state = await audit(page);
  assert.equal(state.rail, 'off', '844x390 falls back to the palette');
  assert.equal(await page.locator('#chartToolRail').isVisible(), false, 'no rail on the phone');
  assert.deepEqual(state.hits, [], 'no overlapping controls at 844x390: ' + JSON.stringify(state.hits));
  await page.locator('#mobileChartToolsBtn').click();
  await page.waitForSelector('#mobileChartTools:not([hidden])');
  const landPalette = await audit(page);
  assert.deepEqual(landPalette.hits, [], 'the open palette collides with nothing at 844x390: ' + JSON.stringify(landPalette.hits));
  assert.equal(await page.locator('.map-sources').isVisible(), false,
    'an open tools sheet hides the basemap switch instead of stacking under it');
  await page.locator('#mobileChartToolsBtn').click();

  // 390x844: the palette is the only path, and it opens as a grid.
  await page.setViewportSize({ width:390, height:844 });
  await settle(page, false);
  state = await audit(page);
  assert.equal(state.rail, 'off', '390x844 uses the palette');
  assert.equal(await page.locator('#mobileChartToolsBtn').isVisible(), true, 'the palette trigger is the only path');
  assert.deepEqual(state.hits, [], 'no overlapping controls at 390x844: ' + JSON.stringify(state.hits));
  await page.locator('#mobileChartToolsBtn').click();
  await page.waitForSelector('#mobileChartTools:not([hidden])');
  const paletteOpen = await audit(page);
  assert.deepEqual(paletteOpen.hits, [], 'the open palette collides with nothing: ' + JSON.stringify(paletteOpen.hits));
  const tiles = await page.locator('#mobileChartTools .tbtn').evaluateAll(nodes => nodes
    .filter(el => el.getClientRects().length && !el.hidden)
    .map(el => ({ id: el.id, text: el.textContent.trim(), w: Math.round(el.getBoundingClientRect().width) })));
  for (const name of ['Weather', 'Layers', 'Measure', 'Gauges']) {
    assert.ok(tiles.some(tile => tile.text === name), 'the palette carries ' + name + ': ' + JSON.stringify(tiles));
  }
  assert.ok(tiles.some(tile => /^Field · /.test(tile.text)), 'the phone field sheet is one tap inside the palette: ' + JSON.stringify(tiles));

  // Other helm shapes the same chrome must survive: a shorter window pulls the
  // camera column up into the basemap switch, which is how this audit earned its
  // keep at 1024x768 with the status bar taking 48 px off the chart.
  for (const [width, height] of [[1280, 800], [1024, 600], [1100, 700], [800, 600]]) {
    await page.setViewportSize({ width, height });
    await settle(page, true);
    const sweep = await audit(page);
    assert.equal(sweep.rail, 'on', width + 'x' + height + ' carries the rail');
    assert.deepEqual(sweep.hits, [], 'no overlapping controls at ' + width + 'x' + height + ': ' + JSON.stringify(sweep.hits));
  }

  assert.deepEqual(errors, []);
  console.log('Chart layout: rail at 1024 with five visible tools, palette below 720, four separate 44 px map controls, zero rect intersections at 1024x768, 844x390 and 390x844.');
} finally {
  await browser?.close();
  server.closeAllConnections();
  await new Promise(resolve => server.close(resolve));
}
