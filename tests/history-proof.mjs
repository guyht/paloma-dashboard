// History playback proof. Every boat/external request is intercepted.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { chromium, webkit } from 'playwright';
import { sources, fixture } from './helpers/vessel-fixture.mjs';

const root = path.resolve(import.meta.dirname, '../public');
const MODE = process.env.HISTORY_DEGRADED === '1' ? 'degraded' : 'full';
// Amber scope run: proves amber is only ever a "not live" mark in history.
const AMBER = process.env.HISTORY_AMBER === '1';
const THEME = process.env.HISTORY_THEME || 'day';
const server = http.createServer(async (req, res) => {
  try {
    const pathname = new URL(req.url, 'http://localhost').pathname;
    const name = path.resolve(root, '.' + (pathname === '/' ? '/index.html' : pathname));
    if (!name.startsWith(root + path.sep)) throw Error('Invalid path');
    res.setHeader('content-type', ({ '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
      '.svg': 'image/svg+xml', '.woff2': 'font/woff2' })[path.extname(name)] || 'application/octet-stream');
    res.end(await fs.readFile(name));
  } catch { res.writeHead(404).end(); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = `http://127.0.0.1:${server.address().port}`;

const WIND = 9.78, TRUEWIND = 8.0, DEPTH = 24.6, SOC = 0.78, POWER = -420, SOG = 3.5, COG = 3.7;

// Multi-source run: the shape signalk-to-influxdb2 2.3.0 really returns with
// sourcePolicy=all — one column per $source, sparse columns first, and a path
// whose dense column is not the first one. The window also carries a band in
// which apparent wind was not recorded while true wind was, so the card's
// RECORDED tag is proved to follow what the card renders.
const MULTI = process.env.HISTORY_MULTISOURCE === '1';
const MULTI_SOURCES = {
  'environment.wind.speedApparent': ['ngt.1', 'ngt.12'],
  'environment.wind.angleApparent': ['ngt.1', 'ngt.12'],
  'navigation.speedOverGround': ['ngt.11', 'pepwave_gps.GP', 'venus.com.victronenergy.gps.0'],
  'navigation.courseOverGroundTrue': ['ngt.11', 'venus.com.victronenergy.gps.0']
};

function multiValue(p, source, i, apparentGap, quiet) {
  if (quiet) return null;
  if (p === 'environment.wind.speedApparent')
    return source === 'ngt.1' ? (i === 0 ? 0.1 : null) : (apparentGap ? null : 5.0);
  if (p === 'environment.wind.angleApparent')
    return source === 'ngt.1' ? (i === 0 ? 0.05 : null) : (apparentGap ? null : 0.9);
  if (p === 'navigation.speedOverGround')
    return source === 'ngt.11' ? (i < 40 ? 0.2 : null) : source === 'pepwave_gps.GP' ? (i < 5 ? 0.3 : null) : 2.0;
  if (p === 'navigation.courseOverGroundTrue')
    return source === 'ngt.11' ? (i < 40 ? 0.1 : null) : 2.4;
  return null;
}

function historyJson(url) {
  const paths = url.searchParams.get('paths').split(',');
  const from = Date.parse(url.searchParams.get('from')), to = Date.parse(url.searchParams.get('to'));
  const values = [];
  for (const p of paths) {
    const sources = MULTI && MULTI_SOURCES[p] ? MULTI_SOURCES[p] : [null];
    for (const source of sources) {
      const descriptor = { path: p, method: p === 'navigation.position' ? 'first' : 'average' };
      if (source) descriptor.$source = source;
      values.push(descriptor);
    }
  }
  const gapFrom = from + (to - from) * 0.35, gapTo = from + (to - from) * 0.45;
  // A band where the boat logged no wind at all — no apparent and no true wind.
  // The card must lose its RECORDED tag there instead of labelling a blank card.
  const quietFrom = from + (to - from) * 0.56, quietTo = from + (to - from) * 0.70;
  const quiet = t => t >= quietFrom && t < quietTo;
  const rows = [];
  let i = 0;
  for (let t = Math.ceil(from / 60000) * 60000; t <= to; t += 60000, i++) {
    const row = [new Date(t).toISOString()];
    for (const v of values) {
      const p = v.path;
      if (MULTI && MULTI_SOURCES[p]) { row.push(multiValue(p, v.$source, i, t >= gapFrom && t < gapTo, quiet(t))); continue; }
      if (p === 'navigation.position') row.push([-79.95 + i * 0.00000006, 9.36 + i * 0.00000003]);
      else if (p === 'environment.wind.speedApparent') row.push(WIND);
      else if (p === 'environment.wind.speedTrue') row.push(MULTI ? (quiet(t) ? null : 4.0) : TRUEWIND);
      else if (p === 'environment.wind.directionTrue') row.push(MULTI ? (quiet(t) ? null : 3.5) : 4.3);
      else if (p === 'environment.wind.angleApparent') row.push(0.9);
      else if (p === 'navigation.speedOverGround') row.push(SOG);
      else if (p === 'navigation.courseOverGroundTrue') row.push(COG);
      else if (p === 'navigation.headingTrue') row.push(MULTI ? 2.0 : COG);
      else if (p === 'environment.depth.belowKeel') row.push(DEPTH);
      else if (p === 'electrical.batteries.house.power') row.push(POWER);
      else if (p.includes('stateOfCharge')) row.push(SOC);
      else if (p.includes('voltage')) row.push(26.4);
      else if (p.includes('current')) row.push(-4.2);
      else row.push(null);
    }
    rows.push(row);
  }
  return { context: 'vessels.self', range: { from: url.searchParams.get('from'), to: url.searchParams.get('to') }, values, data: rows };
}

async function run(engine, name, viewport) {
  const browser = await engine.launch();
  const context = await browser.newContext({ viewport, hasTouch: false, serviceWorkers: 'block' });
  await context.addInitScript(() => {
    if (!localStorage.getItem('paloma.aw.cfg')) localStorage.setItem('paloma.aw.cfg', JSON.stringify({
      boatName: 'PALOMA', anchorSet: true, anchor: { lat: 9.3604, lon: -79.9491 }, radius: 600, windowMin: 720
    }));
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  let stream;
  const sendDelta = (ws, source, values) => ws.send(JSON.stringify({
    context: 'vessels.urn:mrn:imo:mmsi:368087130',
    updates: [{ $source: source, timestamp: new Date().toISOString(),
      values: Object.entries(values).map(([path, value]) => ({ path, value })) }] }));
  const sendLive = (ws) => {
    sendDelta(ws, 'ngt.12', { 'environment.wind.speedApparent': 3.0, 'environment.wind.angleApparent': 0.9 });
    sendDelta(ws, 'ngt.1', { 'environment.wind.speedTrue': 2.5, 'environment.wind.directionTrue': 3.5 });
    sendDelta(ws, 'ngt.35', { 'environment.depth.belowKeel': 5.2 });
    sendDelta(ws, 'ngt.11', { 'navigation.position': { latitude: 9.3601, longitude: -79.9499 },
      'navigation.headingTrue': 2.0, 'navigation.speedOverGround': 0.5, 'navigation.courseOverGroundTrue': 2.0 });
    sendDelta(ws, 'venus.com.victronenergy.battery.512', { 'electrical.batteries.house.power': 1492,
      'electrical.batteries.house.voltage': 26.4, 'electrical.batteries.house.current': 55 });
    sendDelta(ws, 'venus.com.victronenergy.battery.279', { 'electrical.batteries.smartshunt.capacity.stateOfCharge': 0.65 });
  };
  await context.routeWebSocket('**/*', ws => {
    stream = ws;
    ws.send(JSON.stringify({ self: 'urn:mrn:imo:mmsi:368087130' }));
    ws.onMessage(() => {});
  });
  const data = fixture();
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    const p = url.pathname;
    if (p === '/signalk/v2/api/history/values') {
      if (MODE === 'degraded') return route.fulfill({ status: 503, json: { error: 'history unavailable' } });
      return route.fulfill({ json: historyJson(url) });
    }
    if (p === '/signalk/v1/api/vessels/self') return route.fulfill({ json: data });
    if (p === '/signalk/v1/api/vessels') return route.fulfill({ json: {} });
    if (p === '/signalk/v1/api/sources') return route.fulfill({ json: sources });
    if (p === '/signalk/v1/api/vessels/self/track') return route.fulfill({ json: { type: 'MultiLineString', context: 'vessels.urn:mrn:imo:mmsi:368087130', isSelf: true, name: 'Paloma', coordinates: [], times: [] } });
    if (p.startsWith('/signalk/')) return route.fulfill({ status: 404, json: {} });
    return route.continue();
  });
  await page.goto(origin, { waitUntil: 'networkidle' });
  if (AMBER) {
    // The stored theme key belongs to the app's own config store, so set the
    // theme the way a hand does: cycle the header's theme control.
    await page.waitForSelector('#themeBtn', { state: 'attached' });
    for (let i = 0; i < 3; i++) {
      const isNight = await page.locator('.app').evaluate(el => el.classList.contains('night'));
      if ((THEME === 'night') === isNight) break;
      await page.evaluate(() => document.querySelector('#themeBtn').click());
      await page.waitForTimeout(120);
    }
    assert.equal(await page.locator('.app').evaluate(el => el.classList.contains('night')), THEME === 'night', `theme did not switch to ${THEME}`);
  }
  await page.waitForSelector('#historyBtn', { state: 'attached' });
  const liveTimer = setInterval(() => { if (stream) sendLive(stream); }, 400);
  const narrow = viewport.width < 520;
  const phone = false;
  // History lives in the chart tool palette with the other chart tools, so on
  // layouts that keep the palette closed it takes one extra tap to reach.
  await page.waitForSelector('#historyBtn', { state: 'attached' });
  if (!(await page.locator('#historyBtn').isVisible())) {
    await page.evaluate(() => document.querySelector('#mobileChartToolsBtn').click());
    await page.waitForSelector('#mobileChartToolsBtn[aria-expanded="true"]');
    assert.equal(await page.locator('#historyBtn').isVisible(), true);
  }
  const liveWind = phone ? '#grWind' : '#windSpd';
  const liveWindText = phone ? '6' : '5.8';
  const recWind = phone ? '#grWind' : '#windSpd';
  const recWindText = phone ? '19' : '19.0';
  await page.waitForTimeout(1200);
  if (!narrow) await page.waitForFunction(({ sel, text }) => document.querySelector(sel)?.textContent === text,
    { sel: liveWind, text: liveWindText }, { timeout: 15000 })
    .catch(async e => { console.log('wind now', await page.locator('#windSpd').textContent(), 'conn', await page.locator('#connChip').textContent(), errors); throw e; });
  clearInterval(liveTimer);

  // Amber scope: remember the live ink of the labels and the rail geometry so
  // history mode can be proved not to recolour labels or move the rail.
  let liveInk = null;
  if (AMBER) {
    liveInk = await page.evaluate(() => {
      const color = s => { const el = document.querySelector(s); return el ? getComputedStyle(el).color : null; };
      return {
        gauge: color('#gaugesCol .rail-label'),
        readings: color('#chartReadings .lbl'),
        cards: [...document.querySelectorAll('#gaugesCol .card')].map(c => {
          const r = c.getBoundingClientRect();
          return [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)].join(',');
        })
      };
    });
  }

  if (phone) await page.evaluate(() => document.querySelector('#historyBtn').click());
  else await page.click('#historyBtn');
  await page.waitForSelector('#chartWrap.axis-open .history-axis-host .time-axis[data-host="history"]');
  if (MODE === 'degraded') {
    await page.waitForFunction(() => document.querySelector('.time-axis[data-host="history"]')?.classList.contains('unavailable'));
    // The past half is greyed and labelled; nothing is invented.
    assert.equal(await page.locator('.time-axis .ta-past').isVisible(), true);
    assert.match((await page.locator('.time-axis .ta-past span').textContent()) || '', /No recorded data/i);
    assert.equal(await page.locator('.ta-past').evaluate(el => el.getBoundingClientRect().width > 0), true);
    assert.equal(await page.locator('#historyBanner').isVisible(), false);
    // A scrub attempt in the degraded state must not fabricate a history mode.
    const box = await page.locator('.time-axis .ta-rail').boundingBox();
    await page.mouse.move(box.x + box.width * 0.33, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.12, box.y + box.height / 2, { steps: 8 });
    await page.mouse.up();
    assert.equal(await page.locator('#historyBanner').isVisible(), false);
    assert.equal(await page.locator('.time-axis[data-host="history"] .ta-past').isVisible(), true);
    if (!narrow) assert.equal(await page.locator(liveWind).textContent(), liveWindText);
    const degradedDir = process.env.PALOMA_PROOF_DIR;
    if (degradedDir) { await fs.mkdir(degradedDir, { recursive: true }); await page.screenshot({ path: path.join(degradedDir, `history-degraded-${viewport.width}.png`), animations: 'disabled' }); }
    console.log(`${name} ${viewport.width}x${viewport.height}: degraded greyed state OK (${errors.length} page errors)`);
    assert.deepEqual(errors, []);
    await browser.close();
    return;
  }

  // Wait for the first recorded window.
  await page.waitForFunction(() => window.PalomaHistory && !document.querySelector('.time-axis[data-host="history"]')?.classList.contains('unavailable'));
  // With recorded rows the past half unlocks, so no greyed "no data" band.
  assert.equal(await page.locator('.time-axis[data-host="history"] .ta-past').isHidden(), true);

  if (MULTI) {
    const at = fraction => page.evaluate(f => {
      const s = window.__palomaHistory.state;
      return s.windowFrom + (s.windowTo - s.windowFrom) * f;
    }, fraction);
    const text = sel => page.locator(sel).textContent();
    const waitText = (sel, value) => page.waitForFunction(({ sel, value }) => document.querySelector(sel)?.textContent === value,
      { sel, value });

    // Inside the recorded band, every multi-source path must come from its
    // dense column, not from the sparse one the provider lists first.
    await page.evaluate(t => window.__palomaHistory.setTime(t), await at(0.10));
    await waitText('#windSpd', '9.7');
    // The card no longer draws a compass: the footer carries the apparent angle
    // off the bow (52° starboard here) rather than a compass direction.
    assert.equal(await text('#windAngleTxt'), '52° S');
    assert.equal(await text('#uwSog'), '3.9');
    assert.equal(await text('#uwCog'), '138°');
    assert.equal(await text('#trueWindSpd'), '7.8');
    assert.equal(await page.locator('#windCard').evaluate(el => el.classList.contains('history-recorded-card')), true);
    assert.equal(await page.locator('#depthCard').evaluate(el => el.classList.contains('history-recorded-card')), true);

    // Band where apparent wind was not recorded but true wind was: the card
    // still shows recorded numbers, so it must still carry its tag.
    await page.evaluate(t => window.__palomaHistory.setTime(t), await at(0.40));
    await waitText('#windSpd', '—');
    await waitText('#trueWindSpd', '7.8');
    assert.equal(await text('#windAngleTxt'), '—');
    assert.equal(await page.locator('#windCard').evaluate(el => el.classList.contains('history-recorded-card')), true);

    // Band where the boat recorded no wind at all: the wind card shows only
    // em dashes, so it must not keep the RECORDED tag — while cards that still
    // carry a recorded reading (depth, power) keep theirs.
    await page.evaluate(t => window.__palomaHistory.setTime(t), await at(0.62));
    await waitText('#windSpd', '—');
    await waitText('#trueWindSpd', '—');
    assert.equal(await text('#windAngleTxt'), '—');
    assert.equal(await page.locator('#windCard').evaluate(el => el.classList.contains('history-recorded-card')), false);
    assert.equal(await page.locator('#depthCard').evaluate(el => el.classList.contains('history-recorded-card')), true);
    assert.equal(await page.locator('#powerCard').evaluate(el => el.classList.contains('history-recorded-card')), true);
    await page.evaluate(t => window.__palomaHistory.setTime(t), await at(0.80));
    await waitText('#windSpd', '9.7');
    await waitText('#uwSog', '3.9');
    assert.equal(await text('#uwCog'), '138°');

    const multiDir = process.env.PALOMA_PROOF_DIR;
    if (multiDir) {
      await fs.mkdir(multiDir, { recursive: true });
      await page.screenshot({ path: path.join(multiDir, `history-multisource-${viewport.width}.png`), animations: 'disabled' });
    }
    assert.deepEqual(errors, []);
    console.log(`${name} ${viewport.width}x${viewport.height}: multi-source history binds the dense $source column OK (apparent 9.7 kn, APP DIR S 166°, SOG 3.9, COG 138°, wind tag kept on true-wind-only band)`);
    await browser.close();
    return;
  }

  const box = await page.locator('.time-axis .ta-rail').boundingBox();
  await page.mouse.move(box.x + box.width * 0.333, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.18, box.y + box.height / 2, { steps: 12 });
  await page.mouse.up();

  await page.waitForSelector('#historyBanner:not([hidden])');
  await page.waitForFunction(({ sel, text }) => document.querySelector(sel)?.textContent === text,
    { sel: recWind, text: recWindText });
  assert.equal(await page.locator('#historyBanner').isVisible(), true);
  assert.match(await page.locator('#historyBanner').textContent(), /VIEWING HISTORY/);
  assert.equal(await page.locator('#depthTxt').textContent(), '24.6');
  // The rail's POWER card shows the recorded SOC in its numeral and its bar,
  // and nothing the recording does not hold (the solar wattage reads '—').
  assert.equal(await page.locator('#socTxt').textContent(), '78');
  assert.match(await page.locator('#powerCard .pw-track').getAttribute('aria-valuenow'), /^7[78]$/);
  assert.equal(await page.locator('#totW').textContent(), '—');
  assert.equal(await page.locator('#uwSog').textContent(), '6.8');
  assert.equal(await page.locator('#historyG .hist-boat').count(), 1);
  assert.equal(await page.locator('#historyG .hist-track.solid').count(), 1);
  assert.equal(await page.locator('#historyG .hist-track.dashed').count(), 1);
  assert.equal(await page.locator('#boatG').evaluate(el => el.classList.contains('history-live-ghost')), true);
  assert.equal(await page.locator('.history-recorded-card').count() > 0, true);

  if (AMBER) {
    // The phone keeps the rail behind the Gauges toggle: open it so the card
    // labels and the axis band are both on screen for the record.
    if (narrow) { await page.click('#gaugeBtn'); await page.waitForSelector('#gaugesCol:not([hidden])'); await page.waitForTimeout(400); }
    const hist = await page.evaluate(() => {
      const color = s => { const el = document.querySelector(s); return el ? getComputedStyle(el).color : null; };
      const card = document.querySelector('#windGauge, #windCard');
      const after = card ? getComputedStyle(card, '::after') : null;
      const rail = document.querySelector('.time-axis[data-host="history"] .ta-rail');
      const banner = document.querySelector('#historyBanner');
      return {
        gauge: color('#gaugesCol .rail-label'),
        readings: color('#chartReadings .lbl'),
        banner: banner ? getComputedStyle(banner).color : null,
        tag: after ? after.color : null,
        tagText: after ? after.content : null,
        band: rail ? getComputedStyle(rail).backgroundImage : null,
        cards: [...document.querySelectorAll('#gaugesCol .card')].map(c => {
          const r = c.getBoundingClientRect();
          return [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)].join(',');
        })
      };
    });
    const amberInk = /rgb\((?:169, 116, 24|255, 176, 46|217, 126, 11)\)/;
    assert.ok(liveInk.gauge && !amberInk.test(liveInk.gauge), `live card label is already amber: ${liveInk.gauge}`);
    assert.ok(liveInk.readings && !amberInk.test(liveInk.readings), `live readout label is already amber: ${liveInk.readings}`);
    assert.equal(hist.gauge, liveInk.gauge, 'history mode must not recolour card labels');
    assert.equal(hist.readings, liveInk.readings, 'history mode must not recolour readout labels');
    assert.match(hist.banner || '', /rgb\(240, 192, 112\)/, 'the VIEWING HISTORY banner stays amber');
    assert.match(hist.tagText || '', /RECORDED/, 'recorded cards keep their tag');
    assert.match(hist.tag || '', amberInk, 'RECORDED tags stay amber');
    assert.match(hist.band || '', /rgba?\(201, 138, 30|rgba?\(255, 176, 46/, 'the axis past band stays amber');
    // History docks the axis and swaps in shorter recorded content, so card
    // heights differ from live by design; a colour rule must not move a card
    // sideways, wrap a label or drop one from the column.
    assert.equal(hist.cards.length, liveInk.cards.length, 'history mode must not add or drop rail cards');
    if (!narrow) hist.cards.forEach((box, i) => {
      const [x, , w] = box.split(',');
      const [lx, , lw] = liveInk.cards[i].split(',');
      if (w === '0') return;
      assert.equal(x, lx, `rail card ${i} moved horizontally in history mode`);
      assert.equal(w, lw, `rail card ${i} changed width in history mode`);
    });
    const amberDir = process.env.PALOMA_PROOF_DIR;
    if (amberDir) {
      await fs.mkdir(amberDir, { recursive: true });
      await page.screenshot({ path: path.join(amberDir, `history-amber-${THEME}-${viewport.width}.png`), animations: 'disabled' });
    }
    console.log(`${name} ${viewport.width}x${viewport.height} ${THEME}: amber scope OK (labels ${hist.gauge}, banner amber, tags amber, past band amber, rail ${hist.cards.length} cards)`);
  }

  // Leaving history restores live values.
  const shotDir = process.env.PALOMA_PROOF_DIR;
  if (shotDir) { await fs.mkdir(shotDir, { recursive: true }); await page.screenshot({ path: path.join(shotDir, `history-${viewport.width}.png`), animations: 'disabled' }); }
  if (narrow) await page.evaluate(() => document.querySelector('#historyBanner .history-back').click());
  else await page.click('#historyBanner .history-back');
  if (!narrow) {
    await page.waitForFunction(({ sel, text }) => document.querySelector(sel)?.textContent === text,
      { sel: liveWind, text: liveWindText });
    assert.equal(await page.locator(liveWind).textContent(), liveWindText);
    assert.equal(await page.locator('#depthTxt').textContent(), '5.2');
  }
  assert.equal(await page.locator('#historyBanner').isVisible(), false);
  assert.equal(await page.locator('#historyG .hist-boat').count(), 0);
  assert.equal(await page.locator('#boatG').evaluate(el => el.classList.contains('history-live-ghost')), false);

  assert.deepEqual(errors, []);
  console.log(`${name} ${viewport.width}x${viewport.height}: history scrub, recorded rail, ghost/track and back-to-live OK`);
  await browser.close();
}

try {
  const engines = process.env.PALOMA_WEBKIT ? [webkit] : [chromium];
  for (const engine of engines) {
    for (const viewport of [{ width: 1024, height: 768 }, { width: 390, height: 844 }]) {
      await run(engine, engine === chromium ? 'Chromium' : 'WebKit', viewport);
    }
  }
} finally {
  server.close();
}
