// Run after npm run build. This proof blocks all non-local access.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { chromium, webkit } from 'playwright';

const root = path.resolve('public');
const identity = 'vessels.urn:mrn:signalk:uuid:chart-tools-fixture';
const position = { latitude: 9.38, longitude: -79.95 };
const writes = [];
const server = http.createServer(async (req,res) => {
  const json = value => res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify(value));
  const p = new URL(req.url,'http://localhost').pathname;
  if (req.method !== 'GET') { writes.push([req.method,p]); res.writeHead(405).end(); return; }
  if (p === '/signalk/v1/api/vessels/self') return json({navigation:{position:{value:position,timestamp:new Date().toISOString()}}});
  if (p.endsWith('/api/resources/routes')) return json({ reef:{name:'Reef passage',feature:{geometry:{type:'LineString',coordinates:[[-79.9503,9.38],[-79.9497,9.38]]}}} });
  if (p.endsWith('/api/resources/waypoints')) return json({ buoy:{name:'Blue buoy',feature:{geometry:{type:'Point',coordinates:[-79.95,9.38]}}} });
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
let browser;
try {
  browser = process.env.PALOMA_BROWSER === 'webkit' ? await webkit.launch() : await chromium.launch();
  const context = await browser.newContext({ viewport:{width:1100,height:800}, hasTouch:true, serviceWorkers:'block' });
  await context.route(/^https?:/,route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  await context.routeWebSocket('**/*',ws => {
    ws.onMessage(frame => {
      if (JSON.parse(String(frame)).context !== 'vessels.self') return;
      ws.send(JSON.stringify({self:identity}));
      ws.send(JSON.stringify({context:identity,updates:[{timestamp:new Date().toISOString(),$source:'fixture.gps',values:[{path:'navigation.position',value:position}]}]}));
    });
  });
  const page = await context.newPage(), errors = [];
  page.setDefaultTimeout(6000);
  page.on('pageerror',e => errors.push(e.message));
  await page.goto(origin);
  await page.waitForSelector('#boatG[data-position="fresh"]');
  await page.locator('#gaugeBtn').click();
  if (!(await page.locator('#chartToolsBtn').isVisible())) await page.locator('#mobileChartToolsBtn').click();
  await page.locator('#rteBtn').click();
  await page.locator('#rteList .resrow').filter({hasText:'Reef passage'}).getByRole('button',{name:'Show',exact:true}).click();
  await page.waitForSelector('#resG .wpt', {state:'attached'});
  const chart = page.locator('#chart');
  await chart.focus();
  await page.keyboard.press('Shift+F10');
  await page.getByLabel('Map target').selectOption({label:'Route: Reef passage'});
  await page.getByRole('button',{name:'Measure this leg'}).click();
  const summary = page.locator('#measureResult');
  await page.waitForFunction(() => /090° true/.test(document.querySelector('#measureResult').textContent));
  const initial = await summary.textContent();
  const probe = await chart.boundingBox();
  const click = () => page.mouse.click(probe.x+probe.width*.44,probe.y+probe.height*.30);
  await click();
  assert.equal(await summary.textContent(),initial,'third tap must not move or clear endpoints');
  const endpoint = await page.locator('#measureG circle').first().boundingBox();
  const pointer = (type, id, x,y) => chart.dispatchEvent(type,{pointerId:id,pointerType:'touch',
    button:0,clientX:x,clientY:y,bubbles:true});
  const x=endpoint.x+endpoint.width/2, y=endpoint.y+endpoint.height/2;
  await pointer('pointerdown',61,x,y);
  await pointer('pointermove',61,x-20,y-20);
  await pointer('pointercancel',61,x-20,y-20);
  assert.equal(await summary.textContent(),initial,'cancelled endpoint drag must revert');
  await page.getByRole('button',{name:'Move end'}).click();
  await click();
  await page.waitForFunction(old => document.querySelector('#measureResult').textContent.endsWith('true') &&
    document.querySelector('#measureResult').textContent !== old,initial);
  await page.getByRole('button',{name:'Reset',exact:true}).click();
  await page.waitForFunction(() => !document.querySelector('#measureG line'));
  assert.match(await summary.textContent(),/starting point/);
  await page.keyboard.press('Enter');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => /090° true/.test(document.querySelector('#measureResult').textContent));
  await page.keyboard.press('Escape');
  assert.equal(await chart.evaluate(el => el === document.activeElement),true);
  if (!(await page.locator('#chartToolsBtn').isVisible())) await page.locator('#mobileChartToolsBtn').click();
  await page.locator('#rteBtn').click();
  await page.locator('#rteList .resrow').filter({hasText:'Reef passage'}).getByRole('button',{name:'Show',exact:true}).click();
  await chart.focus();
  await page.keyboard.press('Shift+F10');
  await page.getByLabel('Map target').selectOption({label:'Route: Reef passage'});
  await page.getByRole('button',{name:'Edit this route'}).click();
  await page.waitForFunction(() => document.querySelector('#edName').textContent.includes('Reef passage'));
  await page.locator('#edCancel').click();
  // Closing the draft changes chart geometry on the next render. Use the final plotted marker.
  // The plot redraws on the next frame; wait for the buoy to have a real box
  // instead of racing a fixed frame count, which a slower redraw can miss.
  await page.waitForFunction(() => {
    const w = document.querySelector('#resG .wpt');
    return w && w.getBoundingClientRect().width > 0;
  });
  const buoy = await page.locator('#resG .wpt').boundingBox();
  const mapClick = {x:buoy.x+buoy.width/2,y:buoy.y+buoy.height/2};
  await page.mouse.click(mapClick.x,mapClick.y,{button:'right'});
  await page.getByLabel('Map target').selectOption({label:'Waypoint: Blue buoy'});
  await page.getByRole('button',{name:'Measure from waypoint'}).click();
  await page.waitForFunction(() => /end point/.test(document.querySelector('#measureResult').textContent));
  await page.getByRole('button',{name:'Done',exact:true}).click();
  await pointer('pointerdown',62,mapClick.x,mapClick.y+90);
  await page.locator('#menuWrap').waitFor();
  await pointer('pointerup',62,mapClick.x,mapClick.y+90);
  await page.getByRole('button',{name:'Start route draft here'}).click();
  assert.match(await page.locator('#edInfo').textContent(),/^1/);
  await page.locator('#edCancel').click();
  assert.deepEqual(writes,[],'read-only actions and discarded drafts must never write Signal K');
  assert.deepEqual(errors,[]);
  console.log('Chart tools browser passed: keyboard/right-click/hold menu, overlapping targets, editable ruler with drag cancellation, reset, route drafts, no Signal K writes.');
} finally {
  await browser?.close();
  server.closeAllConnections();
  await new Promise(resolve => server.close(resolve));
}
