// node --experimental-strip-types --test tests/forecast-warm.node.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { setImmediate as flush } from 'node:timers/promises';

// Resolve the same extensionless relative imports as Vite, without a browser.
const hooks = registerHooks({
  resolve(id, context, next) {
    // The canvas renderer uses non-erasable TS; these tests never render.
    if (id === './weather-coast') return next('data:text/javascript,export const clearForecastOverLand = undefined');
    return next(/^\.\/[^.]+$/.test(id) ? id + '.ts' : id, context);
  },
});
const { focusForecast, initialForecast, warmForecast } = await import('../src/forecast-warm.ts');
const { archivedFrame, primedGrid, rememberGrid, warmKey } = await import('../src/forecast-cache.ts');
const { enableFrameReuse, loadFrame, loadManifest, primeFrame, readyFrame } = await import('../src/weather.ts');
hooks.deregister();

const baseURI = 'https://helm.invalid/';
const manifest = baseURI + 'weather/manifest.json';
const publishedAt = 'Thu, 01 Jan 2026 01:00:00 GMT';
const weakTag = 'W/"opaque-manifest"';
function feed(run, name) {
  const source = 'Test model';
  const wind = {
    origin: { manifest, source, field: 'wind' }, run, width: 2, height: 2, bounds: [0, 0, 1, 1],
    frames: [{ valid: '2026-01-01T12:00:00Z', url: baseURI + `weather/wind/${name}.json` }],
  };
  return { source, cached: false, layers: { wind } };
}

function setup(t) {
  globalThis.document = Object.assign(new EventTarget(), { baseURI, hidden: false });
  globalThis.location = new URL(baseURI);
  const stores = new Map();
  globalThis.caches = { async open(name) {
    if (!stores.has(name)) stores.set(name, new Map());
    const entries = stores.get(name);
    return {
      match: key => entries.get(key.url ?? key)?.clone(),
      put: (key, value) => entries.set(key, value),
      delete: key => entries.delete(key.url ?? key),
      keys: () => Array.from(entries.keys(), url => ({ url })),
    };
  } };
  const requests = [];
  // A body can finish decoding even after the transport has been cancelled.
  t.mock.method(globalThis, 'fetch', (url, options) => new Promise(resolve => {
    requests.push({ url, signal: options.signal, options, resolve });
  }));
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const stop = warmForecast();
  t.after(() => {
    stop();
    delete globalThis.document;
    delete globalThis.location;
    delete globalThis.caches;
  });
  return { requests, stores };
}

async function confirm(requests, source) {
  await flush();
  const check = requests.at(-1);
  assert.equal(check.url, manifest);
  check.resolve(Response.json({ v: 1, ...source }));
  await flush();
}

test('warm latest wind and all fields before filling wind timeline', async t => {
  const { requests } = setup(t);
  const source = feed('2026-01-01T00:00:00Z', 'firstday');
  const wind = source.layers.wind;
  const start = Date.now() - 6 * 3600000;
  for (const field of ['wind', 'gust', 'wave']) {
    source.layers[field] = { ...wind, origin: { ...wind.origin, field },
      frames: Array.from({length: 16}, (_, i) => ({
        valid: new Date(start + i * 10800000).toISOString(),
        url: baseURI + `weather/${field}/day${i}.json`,
      })) };
  }
  t.mock.timers.tick(120);
  const headers = { 'Last-Modified': publishedAt, ETag: weakTag };
  requests[0].resolve(Response.json({ v: 1, ...source }, { headers }));
  await flush();
  for (let i = 0; i < 9; i++) {
    t.mock.timers.tick(130);
    await flush();
    const frame = requests.at(-1);
    const field = ['wind', 'gust', 'wave'][i] ?? 'wind';
    const k = [2,2,2,3,1,4,0,5,6][i];
    assert.equal(frame.url, source.layers[field].frames[k].url);
    frame.resolve(Response.json({ values: [1,1,1,1], north: [0,0,0,0] }, {
      headers: { 'Last-Modified': publishedAt, ETag: 'W/"grid"' },
    }));
    await flush();
    const check = requests.at(-1);
    assert.equal(check.url, manifest);
    assert.equal(new Headers(check.options.headers).get('If-None-Match'), weakTag);
    t.mock.timers.tick(130);
    await flush();
    assert.equal(requests.at(-1), check, 'confirmation must stay in the single warm lane');
    check.resolve(new Response(null, { status: 304 }));
    await flush();
    assert.ok(primedGrid(warmKey(initialForecast().layers[field], k)));
  }
});

test('replacing the feed cancels a reused URL and discards a late speculative response', async t => {
  const { requests, stores } = setup(t);
  const old = feed('2026-01-01T00:00:00Z', 'rollover');
  const next = feed('2026-01-01T06:00:00Z', 'rollover');
  focusForecast(old, 'wind', 0);
  t.mock.timers.tick(120);
  await flush();
  const first = requests[0];
  focusForecast(old, 'wind', 0, true);
  assert.equal(first.signal.aborted, false, 'same feed refocus should keep warming');
  focusForecast(next, 'wind', 0);
  assert.equal(first.signal.aborted, true);
  t.mock.timers.tick(20);
  await flush();
  assert.equal(requests[1]?.url, first.url, 'replacement must not wait for a late old request');
  requests[1].resolve(Response.json({ values: [2, 2, 2, 2] }));
  await confirm(requests, next);
  first.resolve(Response.json({ values: [1, 1, 1, 1] }));
  await flush();
  assert.equal(primedGrid(warmKey(old.layers.wind, 0)), undefined);
  assert.equal(stores.get('paloma-forecast-warm-v1').size, 1);
  assert.equal(stores.get('paloma-forecast-v1')?.size ?? 0, 0);
  enableFrameReuse(next);
  assert.equal(readyFrame(next.layers.wind, 0).values[0], 2);
  await flush();
  assert.equal(stores.get('paloma-forecast-v1').size, 1);
});

test('a speculative manifest must not replace the last visited feed during an outage', async t => {
  const { requests } = setup(t);
  const signal = new AbortController().signal;
  const visited = feed('2026-01-01T00:00:00Z', 'manifest');
  const newer = feed('2026-01-01T06:00:00Z', 'manifest');
  const visible = loadManifest(signal);
  requests[0].resolve(Response.json({ v: 1, ...visited }));
  await visible;
  t.mock.timers.tick(120);
  requests[1].resolve(Response.json({ v: 1, ...newer }));
  await flush();
  assert.equal(initialForecast().layers.wind.run, newer.layers.wind.run);
  const offline = loadManifest(signal);
  requests[2].resolve(new Response(null, { status: 503 }));
  const fallback = await offline;
  assert.equal(fallback.cached, true);
  assert.equal(fallback.layers.wind.run, visited.layers.wind.run);
});

test('scrubbing back to a still-primed grid restores it to the bounded visited archive', async t => {
  const { stores, requests } = setup(t);
  const source = feed('2026-01-01T00:00:00Z', 'archive');
  const wind = source.layers.wind;
  const start = Date.parse(wind.frames[0].valid);
  const history = () => archivedFrame(manifest, 'wind', start, new AbortController().signal);
  wind.frames = Array.from({ length: 33 }, (_, i) => ({
    valid: new Date(start + i * 3600000).toISOString(), url: baseURI + `weather/wind/archive${i}.json`,
  }));
  enableFrameReuse(source);
  for (const i of wind.frames.keys()) {
    await rememberGrid(warmKey(wind, i), { values: Array(4).fill(i) });
    assert.equal(readyFrame(wind, i).values[0], i);
    await flush();
  }
  assert.equal(await history(), undefined);
  assert.equal(readyFrame(wind, 0).values[0], 0);
  await flush();
  assert.equal((await history())?.grid.values[0], 0);
  assert.equal(stores.get('paloma-forecast-v1').size, 32);
  assert.equal(requests.length, 0);
});

test('a visible request joining a warm flight can use the network despite stalled storage', async t => {
  const { requests } = setup(t);
  const source = feed('2026-01-01T00:00:00Z', 'stalled');
  globalThis.caches.open = () => new Promise(() => {});
  enableFrameReuse(source);
  focusForecast(source, 'wind', 0);
  t.mock.timers.tick(120);
  const visible = loadFrame(source.layers.wind, 0, new AbortController().signal);
  t.mock.timers.tick(200);
  await flush();
  assert.equal(requests.length, 1, 'lookup must give way to the network');
  requests[0].resolve(Response.json({ values: [3, 3, 3, 3] }));
  await confirm(requests, source);
  let grid;
  visible.then(value => { grid = value; });
  await flush();
  t.mock.timers.tick(200);
  await flush();
  assert.equal(grid?.values[0], 3, 'a stuck warm write must not hold the shared response');
});

test('a cached manifest during an outage cannot promote unvisited speculative frames', async t => {
  const { requests, stores } = setup(t);
  const source = feed('2026-01-01T00:00:00Z', 'unvisited');
  const wind = source.layers.wind;
  await rememberGrid(warmKey(wind, 0), { values: [4, 4, 4, 4] });
  source.cached = true;
  enableFrameReuse(source);
  assert.equal(readyFrame(wind, 0), undefined);
  const visible = loadFrame(wind, 0, new AbortController().signal);
  await flush();
  requests[0].resolve(new Response(null, { status: 503 }));
  await assert.rejects(visible, /Forecast request failed/);
  assert.equal(stores.get('paloma-forecast-v1').size, 0);
});

for (const [name, load, manifestDate, frameDate, retry, unavailable] of [
  ['speculative-missing', primeFrame],
  ['speculative-equal', primeFrame, publishedAt, publishedAt],
  ['visible-invalid', loadFrame, publishedAt, 'invalid'],
  ['invalid-http-date', loadFrame, publishedAt, '1'],
  ['retry-missing', loadFrame, undefined, publishedAt, true],
  ['retry-equal', loadFrame, publishedAt, publishedAt, true],
  ['confirmation-unavailable', loadFrame, publishedAt, undefined, false, true],
]) {
  test(`never bind a reused frame URL to an unconfirmed run: ${name}`, async t => {
    const { requests, stores } = setup(t);
    const signal = new AbortController().signal;
    const old = feed('2026-01-01T00:00:00Z', name);
    const next = feed('2026-01-01T06:00:00Z', name);
    const loading = loadManifest(signal);
    requests[0].resolve(Response.json({ v: 1, ...old }, {
      headers: { ETag: weakTag, ...(manifestDate && { 'Last-Modified': manifestDate }) },
    }));
    let live = await loading;
    if (retry) {
      const offline = loadManifest(signal);
      requests.at(-1).resolve(new Response(null, { status: 503 }));
      live = await offline;
      assert.equal(live.cached, true);
    }
    enableFrameReuse(live);
    const wind = live.layers.wind;
    const pending = load(wind, 0, signal);
    await flush();
    const frame = requests.at(-1);
    assert.equal(frame.url, wind.frames[0].url);
    frame.resolve(Response.json({ values: [9, 9, 9, 9] }, {
      headers: frameDate ? { 'Last-Modified': frameDate } : {},
    }));
    await flush();
    const check = requests.at(-1);
    assert.equal(check.url, manifest);
    assert.equal(primedGrid(warmKey(wind, 0)), undefined);
    assert.equal(new Headers(check.options.headers).get('If-None-Match'), weakTag);
    check.resolve(unavailable ? new Response(null, { status: 503 }) : Response.json({ v: 1, ...next }));
    await assert.rejects(pending, unavailable ? /confirmation failed/ : /manifest changed/);
    assert.equal(check.signal, frame.signal);
    assert.equal(check.options.cache, 'no-store');
    assert.equal(check.options.mode, 'same-origin');
    assert.equal(check.options.redirect, 'error');
    if (load === primeFrame) assert.equal(check.options.priority, 'low');
    assert.equal(primedGrid(warmKey(wind, 0)), undefined);
    assert.equal(stores.get('paloma-forecast-warm-v1')?.size ?? 0, 0);
    const visited = stores.get('paloma-forecast-v1');
    assert.equal(visited.size, 1);
    assert.equal((await visited.get(manifest).clone().json()).layers.wind.run, old.layers.wind.run);
  });
}

test('confirmation must still map the same model, geometry and valid time to this URL', async t => {
  const { requests, stores } = setup(t);
  const wind = feed('2026-01-01T00:00:00Z', 'binding').layers.wind;
  for (const change of [
    next => { next.source = 'Another model'; },
    next => { next.layers.wind.bounds[0] = -1; },
    next => { next.layers.wind.width = 3; },
    next => { next.layers.wind.height = 3; },
    next => { next.layers.wind.frames[0].valid = '2026-01-01T15:00:00Z'; },
    next => { next.layers.wind.frames[0].url = 'wind/other.json'; },
  ]) {
    const next = feed(wind.run, 'binding');
    change(next);
    const pending = loadFrame(wind, 0, new AbortController().signal);
    requests.at(-1).resolve(Response.json({ values: [1, 2, 3, 4] }));
    await flush();
    assert.equal(requests.at(-1).url, manifest);
    requests.at(-1).resolve(Response.json({ v: 1, ...next }));
    await assert.rejects(pending, /manifest changed/);
  }
  assert.equal(stores.size, 0);
});

test('a confirmed retry can be visited offline without another manifest check', async t => {
  const { requests } = setup(t);
  const signal = new AbortController().signal;
  const source = feed('2026-01-01T00:00:00Z', 'recover');
  const loading = loadManifest(signal);
  requests[0].resolve(Response.json({ v: 1, ...source }));
  await loading;
  const offline = loadManifest(signal);
  requests[1].resolve(new Response(null, { status: 503 }));
  const wind = (await offline).layers.wind;
  const retry = loadFrame(wind, 0, signal);
  requests[2].resolve(Response.json({ values: [1, 2, 3, 4] }));
  source.layers.wind.frames[0].url = 'wind/recover.json';
  await confirm(requests, source);
  assert.equal((await retry).cached, false);
  const fallback = loadFrame(wind, 0, signal);
  requests[4].resolve(new Response(null, { status: 503 }));
  assert.deepEqual(await fallback, { values: [1, 2, 3, 4], cached: true });
  assert.equal(requests.length, 5);
});

test('cancelling a confirmation discards even a late matching reply', async t => {
  const { requests, stores } = setup(t);
  const controller = new AbortController();
  const source = feed('2026-01-01T00:00:00Z', 'cancel-check');
  const wind = source.layers.wind;
  const pending = primeFrame(wind, 0, controller.signal);
  await flush();
  requests[0].resolve(Response.json({ values: [1, 2, 3, 4] }));
  await flush();
  assert.equal(requests[1].url, manifest);
  controller.abort();
  assert.equal(requests[1].signal.aborted, true);
  requests[1].resolve(Response.json({ v: 1, ...source }));
  await assert.rejects(pending, { name: 'AbortError' });
  assert.equal(primedGrid(warmKey(wind, 0)), undefined);
  assert.equal(stores.get('paloma-forecast-warm-v1').size, 0);
});

test('reject files published after the manifest before warming or archiving them', async t => {
  const { requests, stores } = setup(t);
  const signal = new AbortController().signal;
  const source = feed('2026-01-01T00:00:00Z', 'modified');
  const published = { headers: { 'Last-Modified': 'Thu, 01 Jan 2026 01:00:00 GMT' } };
  const newer = { headers: { 'Last-Modified': 'Thu, 01 Jan 2026 01:00:01 GMT' } };
  const body = { values: [5, 5, 5, 5] };
  const loading = loadManifest(signal);
  requests[0].resolve(Response.json({ v: 1, ...source }, published));
  const live = await loading;
  enableFrameReuse(live);
  const wind = live.layers.wind;
  for (const load of [primeFrame, loadFrame]) {
    const pending = load(wind, 0, signal);
    await flush();
    requests.at(-1).resolve(Response.json(body, newer));
    await assert.rejects(pending, /newer than manifest/);
  }
  assert.equal(readyFrame(wind, 0), undefined);
  assert.equal(stores.get('paloma-forecast-warm-v1').size, 0);
  assert.equal(stores.get('paloma-forecast-v1').size, 1, 'manifest only');

  const offline = loadManifest(signal);
  requests.at(-1).resolve(new Response(null, { status: 503 }));
  const fallback = await offline;
  const stale = loadFrame(fallback.layers.wind, 0, signal);
  requests.at(-1).resolve(Response.json(body, newer));
  await assert.rejects(stale, /newer than manifest/);

  const matching = loadFrame(wind, 0, signal);
  await flush();
  requests.at(-1).resolve(Response.json(body, published));
  await confirm(requests, source);
  assert.equal((await matching).values[0], 5);
  const refresh = loadManifest(signal);
  requests.at(-1).resolve(Response.json({ v: 1, ...source }, newer));
  const replacement = await refresh;
  enableFrameReuse(replacement);
  assert.equal(readyFrame(replacement.layers.wind, 0), undefined, 'same-run republication must revalidate');
});

test('stalled archive storage cannot prevent a verified feed from replacing the warm run', async t => {
  const { requests } = setup(t);
  const old = feed('2026-01-01T00:00:00Z', 'stalled-archive');
  const next = feed('2026-01-01T06:00:00Z', 'stalled-archive');
  focusForecast(old, 'wind', 0);
  globalThis.caches.open = () => new Promise(() => {});
  const loading = loadManifest(new AbortController().signal);
  requests[0].resolve(Response.json({ v: 1, ...next }));
  loading.then(value => focusForecast(value, 'wind', 0));
  await flush();
  t.mock.timers.tick(200);
  await flush();
  assert.equal(initialForecast().layers.wind.run, next.layers.wind.run);
});

test('leaving the boat feed while paused cannot requeue obsolete frames on resume', async t => {
  const { requests } = setup(t);
  focusForecast(feed('2026-01-01T00:00:00Z', 'pause'), 'wind', 0);
  t.mock.timers.tick(120);
  await flush();
  document.hidden = true;
  document.dispatchEvent(new Event('visibilitychange'));
  focusForecast(undefined, 'wind', 0);
  assert.equal(initialForecast(), undefined);
  requests[0].resolve(Response.json({ values: [6, 6, 6, 6] }));
  await flush();
  document.hidden = false;
  document.dispatchEvent(new Event('visibilitychange'));
  t.mock.timers.tick(120);
  await flush();
  assert.equal(requests.length, 1);
});

test('a superseded scrub cannot cancel another visible reader of the same warm flight', async t => {
  const { requests, stores } = setup(t);
  const source = feed('2026-01-01T00:00:00Z', 'scrub');
  const wind = source.layers.wind;
  enableFrameReuse(source);
  focusForecast(source, 'wind', 0);
  t.mock.timers.tick(120);
  await flush();
  const drag = new AbortController();
  const cancelled = assert.rejects(loadFrame(wind, 0, drag.signal), { name: 'AbortError' });
  const visible = loadFrame(wind, 0, new AbortController().signal);
  drag.abort();
  assert.equal(requests[0].signal.aborted, false);
  requests[0].resolve(Response.json({ values: [7, 7, 7, 7] }));
  await confirm(requests, source);
  await cancelled;
  assert.equal(await visible, readyFrame(wind, 0));
  await flush();
  assert.equal(requests.length, 2, 'one frame and one shared confirmation');
  assert.equal(stores.get('paloma-forecast-v1').size, 1);
});

test('opening Chart loads all fields and refreshes without visiting Weather', async t => {
  const {requests}=setup(t);
  const model=feed('2026-02-01T00:00:00Z','all-fields');
  for (const field of ['pressure','sst','cloud','wavePeriod','current']) {
    model.layers[field]={...model.layers.wind,origin:{...model.layers.wind.origin,field},
      frames:[{valid:model.layers.wind.frames[0].valid,url:baseURI+'weather/'+field+'/all.json'}]};
  }
  t.mock.timers.tick(1);
  await flush();
  assert.equal(requests[0]?.url,manifest);
  requests[0].resolve(Response.json({v:1,...model}));
  await flush();
  for(const layer of Object.values(initialForecast().layers)){
    t.mock.timers.tick(150);
    await flush();
    const frame=requests.at(-1);
    assert.equal(frame.url,layer.frames[0].url);
    frame.resolve(Response.json({values:[1,1,1,1],north:[1,1,1,1]}));
    await confirm(requests,model);
  }
  t.mock.timers.tick(300001);
  await flush();
  assert.equal(requests.at(-1).url,manifest);
  assert.equal(requests.length,14);
});

test('runless local wind warms only for its original manifest instance', async t => {
  const {requests,stores}=setup(t);
  const a=feed(undefined,'same-url');
  const b=feed(undefined,'same-url');
  const layer=a.layers.wind;
  focusForecast(a,'wind',0);
  t.mock.timers.tick(20);
  await flush();
  requests[0].resolve(Response.json({values:[1,1,1,1],north:[2,2,2,2]}));
  await confirm(requests,a);
  await flush();
  enableFrameReuse(a);
  enableFrameReuse(b);
  assert.equal(readyFrame(layer,0)?.values[0],1);
  assert.equal(readyFrame(b.layers.wind,0),undefined);
  assert.equal(stores.get('paloma-forecast-warm-v1')?.size??0,0);
});

test('Paloma dated runs preload safely and legacy current vectors decode once across cache reads', async t => {
  const { requests, stores } = setup(t);
  const source = 'Open-Meteo ECMWF/GFS + marine';
  const run = '2026-12-22T00:00:00.000Z';
  const root = baseURI + 'weather/forecast/20261222T00Z/';
  const url = root + 'current/current-20261222T000000Z.json';
  const current = {
    origin: { manifest, source, field: 'current', modified: publishedAt }, run,
    width: 2, height: 2, bounds: [-79, 11, -78, 12], frames: [{valid: run, url}],
  };
  assert.ok(warmKey(current, 0));
  for (const bad of [root + 'wind/a.json', root + 'current/a.json?x', root + 'current/a/b.json',
    url.replace('helm.invalid', 'other.invalid'), url.replace('20261222T00Z', 'wrong')]) {
    assert.equal(warmKey({...current, frames:[{valid:run,url:bad}]}, 0), undefined);
  }
  const signal = new AbortController().signal;
  enableFrameReuse({ source, layers: { current } });
  const task = primeFrame(current, 0, signal);
  await flush();
  assert.equal(requests[0].url, url);
  const raw = { values:[1.06,0,null,-1.852], north:[1.06,0,null,0] };
  requests[0].resolve(Response.json(raw, {headers:{'Last-Modified':'Thu, 01 Jan 2026 00:00:00 GMT'}}));
  await task;
  const fresh = readyFrame(current, 0);
  const check = grid => {
    assert.equal(grid.currentEncoding, 'toward-kn');
    assert.deepEqual(grid.values, [-1.06/1.852,0,null,1]);
    assert.deepEqual(grid.north, [-1.06/1.852,0,null,0]);
  };
  check(fresh);
  await flush();
  const history = async () => (await archivedFrame(manifest, 'current', Date.parse(run), signal)).grid;
  check(await history());
  // Read a pre-fix archived body with the original frame metadata.
  const cache = stores.get('paloma-forecast-v1');
  const [[key, entry]] = cache;
  cache.set(key, Response.json(raw, {headers:entry.headers}));
  check(await history());
  const offline = loadFrame({...current}, 0, signal);
  requests.at(-1).resolve(new Response(null, {status:503}));
  check(await offline);
});

test('current set, drift and passage component agree with Open-Meteo on both sides of Panama', async () => {
  const { pointDirection, currentAlongCourse, sample, fieldColor, scaleLabels } = await import('../src/weather.ts');
  const { decodeBoatGrid } = await import('../src/boat-current.ts');
  const origin = { field:'current', source:'Open-Meteo ECMWF/GFS + marine' };
  // 22 Dec 2026, 00 UTC. Legacy east/north, then the same Marine API
  // cells in degrees toward and km/h. Publisher rounds components to .01.
  for (const [u,v,set,speed] of [
    [1.06,1.06,225,1.5], [.36,.18,243,.4], [2.19,.71,252,2.3],
    [1.61,1.78,222,2.4], [1.42,3.2,204,3.5], [1.21,.88,234,1.5], [1.66,.92,241,1.9],
  ]) {
    const layer = { bounds:[0,0,1,1], width:2, height:2 };
    const grid = decodeBoatGrid(origin, {values:[u], north:[v]});
    const p = [0,1];
    const drift = speed / 1.852;
    assert.ok(Math.abs(pointDirection(layer,grid,p,'current') - set) <= 1);
    assert.ok(Math.abs(sample(layer,grid,p) - drift) < .004);
    assert.ok(Math.abs(currentAlongCourse(layer,grid,p,set) - drift) < .004);
    assert.ok(Math.abs(currentAlongCourse(layer,grid,p,set+180) + drift) < .004);
  }
  assert.deepEqual(scaleLabels('current'), [0,.4,.8,1.6,2,3.2]);
  assert.equal(fieldColor('current', 5), fieldColor('current',3.2));
  for (const speed of [5,10,15,20,30,45])
    assert.equal(fieldColor('wind',speed),fieldColor('gust',speed));
});

test('the immutable boat index refreshes every minute without invalidating the timeline', async t => {
  const {requests,stores} = setup(t);
  const {nextForecast, forecastTip} = await import('../src/forecast-schedule.ts');
  const now = Date.parse('2026-12-22T03:38:00Z');
  const run = Date.parse('2026-12-22T00:00:00Z');
  const headers = {'Last-Modified':new Date(run + 28 * 60000).toUTCString()};
  const model = hour => ({
    v:1,source:'Open-Meteo ECMWF/GFS + marine',maxAgeMinutes:720,
    layers:{wind:{run:new Date(run+hour*3600000).toISOString(),width:2,height:2,bounds:[0,0,1,1],
      frames:Array.from({length:6},(_,i)=>({
        valid:new Date(run+(hour+i*3)*3600000).toISOString(),
        url:'forecast/20261222T0'+hour+'Z/wind/wind-'+i+'.json',
      }))}},
  });
  const reply = async (hour,extra=0) => {
    assert.equal(requests.at(-1).url,manifest);
    requests.at(-1).resolve(Response.json(model(hour),{headers:{
      'Last-Modified':new Date(run + (hour*60+29+extra)*60000).toUTCString(),
    }}));
    await flush();
  };
  t.mock.timers.tick(1);
  await reply(0);
  const eta = nextForecast(initialForecast());
  assert.equal(forecastTip(eta,now),'Next forecast ~2h 52m');
  assert.equal(forecastTip(eta,eta),'Forecast due');
  assert.equal(forecastTip(eta,eta + 60*60000),'Forecast delayed');
  assert.equal(forecastTip(undefined,now),'');
  t.mock.timers.tick(30);
  await flush();
  assert.equal(requests.length,6,'one index, five parallel frames');
  for (const req of requests.slice(1)) req.resolve(Response.json({values:[2,2,2,2],north:[3,3,3,3]},{headers}));
  await flush();
  t.mock.timers.tick(30);
  await flush();
  assert.equal(requests.length,7);
  assert.equal(stores.get('paloma-forecast-v1')?.size ?? 0,0);
  requests.at(-1).resolve(Response.json({values:[2,2,2,2],north:[3,3,3,3]},{headers}));
  await flush();
  assert.equal(stores.get('paloma-forecast-v1').size,1);
  const previous = initialForecast().layers.wind;
  t.mock.timers.tick(60000);
  await reply(0,10);
  t.mock.timers.tick(50);
  await flush();
  assert.equal(requests.length,8, 'index rewrite does not redownload any grids');
  const fresh = initialForecast();
  enableFrameReuse(fresh);
  assert.equal(readyFrame(fresh.layers.wind,0),primedGrid(warmKey(previous,0)));
  t.mock.timers.tick(60000);
  await reply(6);
  assert.equal(nextForecast(initialForecast()),eta+6*3600000);
  t.mock.timers.tick(30);
  await flush();
  assert.equal(requests.length,14);
  assert.ok(requests.slice(9).every(r=>r.url.includes('20261222T06Z')));
  const saved = await stores.get('paloma-forecast-v1').get(manifest).clone().json();
  assert.equal(saved.layers.wind.run, previous.run, 'do not promote a partially downloaded run');
});
