// node --experimental-strip-types --test tests/chart-cache.node.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import * as tiles from '../src/chart-cache.ts';
const chart = { name: 'Test', id: 'test', url: '/signalk/chart-tiles/test/{z}/{x}/{y}' };

test('only ordinary local Signal K raster templates participate', () => {
  assert.ok(tiles.cacheableChart(chart));
  for (const url of [
    '//elsewhere/{z}/{x}/{y}',
    'https://elsewhere/{z}/{x}/{y}',
    '/other/{z}/{x}/{y}',
    chart.url + '?key=private',
    chart.url.replace('test', '..'),
    chart.url.replace('test', '%2e%2e'),
    chart.url.replace('test', 'a/b'),
  ]) {
    assert.equal(tiles.cacheableChart({ ...chart, url }), false);
  }
});
const view = [
  { x: 3, y: 3, z: 3 },
  { x: 4, y: 3, z: 3 },
  { x: 3, y: 4, z: 3 },
  { x: 4, y: 4, z: 3 },
];
const center = { lng: 1, lat: 1 };
test('prefetch prioritises centre detail, then a limited ring outside visible XYZ tiles', () => {
  const plan = tiles.nearby(chart, view, center);
  assert.deepEqual(plan?.[0], { x: 8, y: 7, z: 4 });
  assert.equal(plan.filter((t) => t.z === 4).length, 8);
  const pan = plan.filter((t) => t.z === 3);
  assert.equal(pan.length, 4);
  assert.ok(pan.every(({ x, y }) => x === 2 || x === 5 || y === 2 || y === 5));
  assert.equal(new Set(plan.map((t) => JSON.stringify(t))).size, plan.length);
});
test('never warms outside provider bounds/zoom, even when overzoomed', () => {
  const constrained = { ...chart, bounds: [0, 0, 1, 1] };
  assert.deepEqual(tiles.nearby(constrained, view, center), [{ z: 4, x: 8, y: 7 }]);
  for (const limits of [{ maxzoom: 3 }, { minzoom: 5 }, { bounds: [1, 2, 3] }])
    assert.deepEqual(tiles.nearby({ ...constrained, ...limits }, view, center), []);
  assert.equal(tiles.chartCeiling({ ...chart, name: 'Navionics Sonar', maxzoom: 20 }), 16);
  assert.equal(tiles.chartCeiling({ ...chart, name: 'Navionics Sonar', maxzoom: 14 }), 14);
  const edge = tiles.nearby(chart, [{ z: 3, x: 7, y: 0 }], { lng: -181, lat: 85 });
  assert.ok(edge.some((t) => t.x === 0 && t.z === 3));
  assert.ok(edge.every((t) => t.y >= 0 && t.x >= 0 && t.x < 2 ** t.z));
});
const tile = { z: 3, x: 4, y: 3 };
const signal = new AbortController().signal;
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64',
);
const image = (headers = {}) =>
  new Response(png, { headers: { 'Content-Type': 'image/png', ...headers } });
function fixture(t, respond = image) {
  const store = new Map(),
    requests = [];
  const cache = {
    async match(key) {
      return store.get(key)?.clone();
    },
    async put(key, value) {
      store.set(key, value);
    },
    async keys() {
      return [...store.keys()];
    },
    async delete(key) {
      return store.delete(key);
    },
  };
  const previous = {};
  for (const [key, value] of Object.entries({
    location: { origin: 'https://helm.test' },
    caches: {
      async open() {
        return cache;
      },
    },
    async fetch(url, options) {
      requests.push({ url, options });
      return respond();
    },
    async createImageBitmap(blob) {
      if (!png.equals(Buffer.from(await blob.arrayBuffer()))) throw Error('invalid bitmap');
      return { width: 1, height: 1, close() {} };
    },
  })) {
    previous[key] = globalThis[key];
    globalThis[key] = value;
  }
  t.after(() => Object.assign(globalThis, previous));
  return { store, requests, cache };
}
const flushed = () => new Promise((resolve) => setImmediate(resolve));
test('validated tiles survive a fresh module but never outlive the server freshness budget', async (t) => {
  const { requests } = fixture(t, () => image({ 'Cache-Control': 'max-age=10', Age: '3' }));
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  const first = await tiles.loadTile(chart, tile, signal);
  assert.equal(first?.data.width, 1);
  assert.equal(first.expires.getTime(), now + 7000);
  await flushed();
  const reloaded = await import('../src/chart-cache.ts?reload');
  now += 6000;
  const second = await reloaded.loadTile(chart, tile, signal);
  assert.equal(second.expires.getTime(), first.expires.getTime());
  assert.equal(requests.length, 1);
  assert.equal(requests[0].options.redirect, 'error');
  assert.equal(requests[0].options.mode, 'same-origin');
  assert.equal(requests[0].options.cache, 'no-store');
  now += 1001;
  await reloaded.loadTile(chart, tile, signal);
  assert.equal(requests.length, 2);
  await flushed();
});
test('a cache hit that expires during decode is released and replaced before rendering', async (t) => {
  const { requests } = fixture(t, () => image({ 'Cache-Control': 'max-age=1' }));
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  await tiles.loadTile(chart, tile, signal);
  await flushed();
  let closed = false;
  t.mock.method(globalThis, 'createImageBitmap', async () => {
    now += 1000;
    return { close() { closed = true; } };
  }, { times: 1 });
  const result = await tiles.loadTile(chart, tile, signal);
  assert.equal(requests.length, 2);
  assert.ok(closed);
  assert.equal(result.expires.getTime(), now + 1000);
  await flushed();
});
test('no-store, revalidation, expired and credential-varying responses remain display only', async (t) => {
  let headers;
  const { store } = fixture(t, () => image(headers));
  for (headers of [
    { 'Cache-Control': 'private, NO-STORE' },
    { 'Cache-Control': 'no-cache' },
    { 'Cache-Control': 'max-age=0' },
    { 'Cache-Control': 'max-age=30', Age: '31' },
    { Expires: 'Thu, 01 Jan 1970 00:00:00 GMT' },
    { Vary: 'Cookie' },
    { Date: new Date(Date.now() - 7200000).toUTCString() },
  ]) {
    const result = await tiles.loadTile(chart, tile, signal);
    assert.equal(result.data.width, 1);
    assert.equal(result.reusable, false);
    await flushed();
    assert.equal(store.size, 0);
  }
});
test('spent freshness clears the renderer deadline without arming a refresh loop', async (t) => {
  let response;
  const { visible, requests, store } = viewport(t, () => response);
  const now = Date.UTC(2026, 0, 1);
  t.mock.method(Date, 'now', () => now);
  for (const headers of [
    { 'Cache-Control': 'max-age=0' },
    { 'Cache-Control': 'max-age=30', Age: '30' },
    { 'Cache-Control': 'max-age=30', Age: '31' },
    { Expires: new Date(now - 1000).toUTCString() },
    { Expires: 'invalid' },
    { 'Cache-Control': 'no-cache' },
    { 'Cache-Control': 'no-store' },
    { Vary: 'Authorization' },
  ]) {
    for (const status of [200, 204]) {
      response = status === 200 ? image(headers) : new Response(null, { status, headers });
      const result = await visible();
      assert.equal(result.reusable, false);
      // MapLibre ignores an omitted expiry on reload, but a Date at zero
      // clears any previous timestamp and doesn't schedule another request.
      assert.equal(result.expires.getTime(), 0, JSON.stringify({ status, headers }));
    }
  }
  const foreground = requests.length;
  t.mock.timers.tick(500);
  await flushed();
  assert.equal(requests.length, foreground);
  assert.equal(store.size, 0);
});
test('ambiguous age directives cannot extend freshness or enter storage', async (t) => {
  let headers;
  const { store } = fixture(t, () => image(headers));
  for (headers of [
    { 'Cache-Control': 'public, max-age=900, MAX-AGE=0' },
    { 'Cache-Control': 'max-age="600' },
    { 'Cache-Control': 'max-age=90', Age: '-1' },
    { 'Cache-Control': 'max-age=90', Age: '1.5' },
  ]) {
    const result = await tiles.loadTile(chart, tile, signal);
    assert.equal(result.reusable, false, JSON.stringify(headers));
    assert.equal(result.expires.getTime(), 0);
    await flushed();
    assert.equal(store.size, 0);
  }
  headers = { 'Cache-Control': 'public, max-age="30", immutable', Age: '10' };
  const now = Date.now();
  t.mock.method(Date, 'now', () => now);
  assert.equal((await tiles.loadTile(chart, tile, signal)).expires.getTime(), now + 20000);
  await flushed();
});
test('rejects HTML, corrupt images and HTTP errors, preserving 404 and empty-tile semantics', async (t) => {
  let response;
  const { store } = fixture(t, () => response);
  for (response of [
    image({ 'Content-Type': 'text/html' }),
    new Response('<html>login</html>', { headers: { 'Content-Type': 'image/png' } }),
    new Response('error', { status: 500 }),
  ]) {
    await assert.rejects(tiles.loadTile(chart, tile, signal));
  }
  response = new Response(null, { status: 404 });
  await assert.rejects(tiles.loadTile(chart, tile, signal), { status: 404 });
  response = new Response(null, { status: 204 });
  assert.equal((await tiles.loadTile(chart, tile, signal)).data.byteLength, 0);
  await flushed();
  assert.equal(store.size, 0);
});

test('corrupt local entry falls back to network; cancelled reads do not return tiles', async (t) => {
  const { store, requests } = fixture(t);
  await tiles.loadTile(chart, tile, signal);
  await flushed();
  const [[key, value]] = store;
  store.set(key, new Response('bad', { headers: value.headers }));
  const next = await tiles.loadTile(chart, tile, signal);
  assert.equal(next.data.width, 1);
  assert.equal(requests.length, 2);
  await flushed();
  await assert.rejects(tiles.loadTile(chart, tile, AbortSignal.abort()), { name: 'AbortError' });
  assert.equal(requests.length, 2);
});
test('bounded FIFO evicts old entries after a burst, retains a large working set within 2048 tiles', async (t) => {
  const { store } = fixture(t);
  for (let i=0; i<2000; i++) store.set('old'+i, new Response());
  for (let x = 0; x < 140; x += 10) {
    await Promise.all(
      Array.from({ length: 10 }, (_, i) => tiles.loadTile(chart, { x: x + i, y: 1, z: 8 }, signal)),
    );
    await flushed();
  }
  assert.ok(store.size > 1900 && store.size <= 2048);
  assert.ok(!store.has('old0'));
  assert.ok([...store.keys()].some((key) => key.includes('/8/139/1')));
});
test('oversized tiles and unavailable storage still render but do not trigger warming', async (t) => {
  const { store } = fixture(
    t,
    () =>
      new Response(new Uint8Array(512 * 1024 + 1), { headers: { 'Content-Type': 'image/png' } }),
  );
  t.mock.method(globalThis, 'createImageBitmap', async () => ({ width: 256, height: 256 }));
  assert.equal((await tiles.loadTile(chart, tile, signal)).reusable, false);
  await flushed();
  assert.equal(store.size, 0);
  globalThis.caches.open = async () => {
    throw Error('disabled');
  };
  assert.equal((await tiles.loadTile(chart, tile, signal)).data.width, 256);
});
function viewport(t, respond) {
  const net = fixture(t, respond);
  const events = new EventTarget();
  const connection = new EventTarget();
  const doc = new EventTarget();
  const old = globalThis.document;
  globalThis.document = doc;
  Object.defineProperty(navigator, 'connection', { value: connection, configurable: true });

  const map = {
    on: events.addEventListener.bind(events),
    off: events.removeEventListener.bind(events),
    getCenter: () => center,
    getZoom: () => 2,
    isMoving: () => false,
    isSourceLoaded: () => true,
    coveringTiles: () => view.map((canonical) => ({ canonical })),
    getContainer: () => ({ checkVisibility: () => true }),
  };
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const handlers = new Map();
  const source = tiles.installChartCache(
    map,
    chart,
    (id, handler) => handlers.set(id, handler),
    (id) => handlers.delete(id),
    true,
  );
  assert.ok(source?.url.startsWith('paloma-chart-'));
  const visible = (path = '3/4/3') =>
    handlers
      .values()
      .next()
      .value({ url: source.url.replace('{z}/{x}/{y}', path) }, new AbortController());
  t.after(() => {
    source.stop();
    globalThis.document = old;
    delete navigator.connection;
  });
  return {
    ...net,
    map,
    handlers,
    source,
    visible,
    doc,
    connection,
    emit: (name) => events.dispatchEvent(new Event(name)),
  };
}

test('a slow renderer starts warming after the visible source finishes', async (t) => {
  const { visible, requests, emit, map } = viewport(t);
  map.isSourceLoaded = () => false;
  await visible();
  t.mock.timers.tick(500);
  await flushed();
  assert.equal(requests.length, 1);
  map.isSourceLoaded = () => true;
  emit('sourcedata');
  t.mock.timers.tick(500);
  await flushed();
  assert.ok(requests.length > 1);
});

test('a visible tile comes first, then a finite, settled, low-priority batch', async (t) => {
  const { visible, requests, emit, handlers } = viewport(t);
  const result = await visible();
  assert.equal(result.data.width, 1);
  t.mock.timers.tick(200);
  await flushed();
  assert.equal(requests.length, 1);
  t.mock.timers.tick(600);
  await flushed();
  assert.equal(requests.length, 29);
  assert.ok(requests.slice(1).every((r) => r.options.priority === 'low'));
  assert.ok(requests.some(r=>r.url.endsWith('/4/8/7')));
  emit('remove');
  assert.equal(handlers.size, 0);
});
test('save-data and hidden tabs pause warm work, visible traffic cancels it', async (t) => {
  const { visible, requests, connection, doc, emit } = viewport(t, () =>
    requests.at(-1)?.options.priority === 'low'
      ? new Promise((_, reject) => {
          requests.at(-1).options.signal.addEventListener('abort', () => reject(Error('aborted')));
        })
      : image(),
  );
  connection.saveData = true;
  await visible();
  async function advance() {
    t.mock.timers.tick(500);
    await flushed();
  }
  await advance();
  assert.equal(requests.length, 1);
  connection.saveData = false;
  connection.dispatchEvent(new Event('change'));
  await advance();
  assert.equal(requests.length, 2);
  doc.hidden = true;
  doc.dispatchEvent(new Event('visibilitychange'));
  assert.ok(requests[1].options.signal.aborted);
  await advance();
  assert.equal(requests.length, 2);
  doc.hidden = false;
  doc.dispatchEvent(new Event('visibilitychange'));
  await advance();
  assert.equal(requests.length, 3);
  await visible('3/3/3');
  assert.ok(requests[2].options.signal.aborted);
  assert.equal(requests[3].options.priority, 'auto');
  await advance();
  assert.equal(requests.length, 5);
  emit('zoomstart');
  assert.ok(requests[4].options.signal.aborted);
  await advance();
  assert.equal(requests.length, 5);
  emit('moveend');
  await advance();
  assert.equal(requests.length, 6);
  emit('remove');
  assert.ok(requests[5].options.signal.aborted);
  await advance();
  assert.equal(requests.length, 6);
});

test('an unfinished visible request holds the entire speculative queue', async (t) => {
  let resolve;
  const { visible, requests } = viewport(t, () =>
    requests.length === 1
      ? image()
      : new Promise((done) => {
          resolve = done;
        }),
  );
  await visible();
  const pending = visible('3/3/3');
  await flushed();
  t.mock.timers.tick(500);
  await flushed();
  assert.equal(requests.length, 2);
  resolve(image());
  await pending;
});
test('movement from the other split pane cancels a now-obsolete batch, not a GPS nudge', async (t) => {
  const { visible, requests, map, emit } = viewport(t, () =>
    requests.length > 1
      ? new Promise((_, reject) =>
          requests.at(-1).options.signal.addEventListener('abort', () => reject(Error())),
        )
      : image(),
  );
  let shift = 0;
  map.project = () => ({ dist: () => shift });
  await visible();
  t.mock.timers.tick(500);
  await flushed();
  const active = requests[1].options.signal;
  shift = 0.5;
  emit('move');
  assert.equal(active.aborted, false);
  shift = 200;
  emit('move');
  assert.equal(active.aborted, true);
});

test('live tiles retain their provider expiry when device storage is disabled', async (t) => {
  fixture(t, () => image({ 'Cache-Control': 'max-age=30' }));
  globalThis.caches.open = async () => {
    throw Error('not allowed');
  };
  const result = await tiles.loadTile(chart, tile, signal);
  assert.ok(result.expires.getTime() <= Date.now() + 30000);
});
test('a late first cache open still stores the visible raster and wakes detail preloading', async (t) => {
  const { visible, requests, cache } = viewport(t);
  let release;
  const delayed = new Promise(resolve => { release = resolve; });
  globalThis.caches.open = () => delayed;
  const pending = visible();
  t.mock.timers.tick(200);
  await flushed();
  assert.equal((await pending).data.width, 1);
  assert.equal(requests.length, 1);
  release(cache);
  await flushed();
  assert.equal((await cache.keys()).length, 1);
  t.mock.timers.tick(500);
  await flushed();
  assert.ok(requests.some(r => r.options.priority === 'low'));
});

for (const state of ['expired', 'corrupt', 'aborted', 'too late']) {
  test(`late cache recovery: ${state}`, async (t) => {
    let complete;
    const { cache, store } = viewport(t, () => new Promise(resolve => { complete = resolve; }));
    const key = 'https://helm.test/signalk/chart-tiles/test/3/4/3?_chart=test';
    const original = new Response('broken', { headers: {
      'Content-Type': 'image/png', 'x-chart-until': String(Date.now() + (state === 'expired' ? -100 : 10000)),
    }});
    if (state === 'expired' || state === 'corrupt') store.set(key, original);
    let open;
    globalThis.caches.open = () => new Promise(resolve => { open = resolve; });
    const controller = new AbortController();
    let woke = false;
    const request = tiles.loadTile(chart, tile, controller.signal, false, () => { woke = true; });
    t.mock.timers.tick(200);
    await flushed();
    if (state === 'too late') t.mock.timers.tick(3000);
    complete(image());
    assert.equal((await request).data.width, 1);
    if (state === 'aborted') controller.abort();
    open(cache);
    await flushed();
    if (state === 'expired' || state === 'corrupt') {
      assert.equal(woke, true);
      assert.deepEqual(Buffer.from(await store.get(key).arrayBuffer()), png);
    } else {
      assert.equal(woke, false);
      assert.equal(store.size, 0);
    }
  });
}

test('a stalled cache cannot hold the foreground chart hostage', async (t) => {
  const { requests } = fixture(t);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  globalThis.caches.open = () => new Promise(() => {});
  const pending = tiles.loadTile(chart, tile, signal);
  t.mock.timers.tick(200);
  await flushed();
  assert.equal(requests.length, 1);
  assert.equal((await pending).data.width, 1);
});

test('source variants marked online, live or non-cached use native loading', () => {
  for (const name of ['Satellite non-cached', 'Satellite online', 'Uncached imagery', 'Live radar'])
    assert.equal(tiles.cacheableChart({ ...chart, name }), false);
});
test('punctuated opt-outs, observation sources and live URL aliases bypass storage and warming', () => {
  for (const marker of [
    'Satellite (online)', 'satellite.no-cache', 'no cache', 'nocache', 'tiles_non_cached',
    'nws-radar-caribbean', 'rainviewer-radar', 'eumetsat-lightning', 'imagery-live',
  ]) {
    assert.equal(tiles.cacheableChart({ ...chart, name: marker }), false, marker);
    assert.equal(tiles.cacheableChart({ ...chart, id: marker }), false, marker);
    assert.equal(tiles.cacheableChart({ ...chart, url: chart.url.replace('test', marker) }), false, marker);
  }
  assert.ok(tiles.cacheableChart({ ...chart, name: 'Olive Bay (cached)' }));
});
test('a hung speculative fetch times out without queuing further work', async (t) => {
  const { visible, requests } = viewport(t, () =>
    requests.length > 1
      ? new Promise((_, reject) =>
          requests.at(-1).options.signal.addEventListener('abort', () => reject(Error())),
        )
      : image(),
  );
  await visible();
  t.mock.timers.tick(500);
  await flushed();
  assert.equal(requests.length, 2);
  t.mock.timers.tick(20000);
  await flushed();
  assert.equal(requests.length, 2);
  assert.ok(requests[1].options.signal.aborted);
});

test('explicit no-store also prevents warm work and respects short foreground expiry', async (t) => {
  const { visible, requests } = viewport(t, () =>
    image({ 'Cache-Control': 'no-store, max-age=60' }),
  );
  const result = await visible();
  assert.ok(result.expires.getTime() <= Date.now() + 60000);
  t.mock.timers.tick(500);
  await flushed();
  assert.equal(requests.length, 1);
});
test('quota failure is invisible to the foreground and speculative bitmaps are released', async (t) => {
  const { cache, visible, requests } = viewport(t);
  cache.put = async () => {
    throw Error('quota');
  };
  let closed = 0;
  t.mock.method(globalThis, 'createImageBitmap', async () => ({
    width: 1,
    close() {
      closed++;
    },
  }));
  assert.equal((await visible()).data.width, 1);
  t.mock.timers.tick(500);
  await flushed();
  assert.equal(requests.length, 2);
  assert.equal(closed, 1);
});

test('sailing prefetch covers zoom out and favours the course ahead',()=>{
  const plan=tiles.nearby(chart,view,center,16,{x:1,y:0});
  assert.ok(plan.some(t=>t.z===2));
  assert.equal(plan.find(t=>t.z===3).x,5);
  assert.equal(new Set(plan.map(t=>JSON.stringify(t))).size,plan.length);
});

test('concurrent map panes share the raster request and abort independently',async t=>{
  let complete;
  const {requests}=fixture(t,()=>new Promise(resolve=>{complete=resolve}));
  const first=new AbortController();
  const a=tiles.loadTile(chart,tile,first.signal);
  const b=tiles.loadTile(chart,tile,signal);
  await flushed();
  assert.equal(requests.length,1);
  first.abort();
  assert.equal(requests[0].options.signal.aborted,false);
  complete(image());
  await assert.rejects(a,{name:'AbortError'});
  assert.equal((await b).data.width,1);
});
