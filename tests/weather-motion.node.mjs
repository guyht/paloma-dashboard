// node --experimental-strip-types --test tests/weather-motion.node.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

// Resolve the app's extensionless TS imports like Vite (see forecast-warm).
const hooks = registerHooks({
  resolve(id, context, next) {
    return next(/^\.\/[^.]+$/.test(id) ? id + '.ts' : id, context);
  },
});
const { waveVectors, drawWeatherArrows } = await import('../src/weather-arrows.ts');
const { drawWeatherFlow } = await import('../src/weather-flow.ts');
const { decodeBoatGrid } = await import('../src/boat-current.ts');
hooks.deregister();

test('only finite positive seas with valid origin bearings give unit travel vectors', () => {
  const height = { values: [0.5, 8, 1, 1, Infinity, 0, null, 2] };
  const origin = { values: [270, 270, -1, 361, 90, 180, 180, 360] };
  const result = waveVectors(height, origin);
  assert.deepEqual(result.values.slice(0, 7), [1, 1, null, null, null, null, null]);
  assert.equal(result.north[7], -1);
  assert.equal(waveVectors(height, { values: [90] }), undefined);
  assert.equal(waveVectors({ values: [1] }, { values: [null] }), undefined);
  assert.equal(waveVectors({ values: [1] }, { values: [''] }), undefined);
});
const layer = { bounds: [179, -1, 183, 1], width: 2, height: 2, frames: [] };
const uniform = (east, north) => ({ values: Array(4).fill(east), north: Array(4).fill(north) });

// Record real canvas draw commands. No browser, map tiles or wall clock required.
function scene(t, width = 360, height = 300) {
  const media = Object.assign(new EventTarget(), { matches: false });
  const canvas = { style: {}, setAttribute() {}, getContext: () => ctx, remove() {} };
  const strokes = [];
  const ctx = {
    scale() {}, setTransform() {}, clearRect() { strokes.length = 0; },
    stroke(path) { strokes.push({ width: this.lineWidth, color: this.strokeStyle, lines: path.lines }); },
  };
  const base = {
    clientWidth: width, clientHeight: height, after() {},
    getBoundingClientRect: () => ({ width, height }),
  };
  const events = new EventTarget();
  const map = {
    getCanvas: () => base, getBearing: () => 0, isMoving: () => false,
    on: events.addEventListener.bind(events), off: events.removeEventListener.bind(events),
    unproject([x, y]) {
      this.samples = (this.samples ?? 0) + 1;
      return { lng: -181 + 4*x/base.clientWidth, lat: 1 - 2*y/base.clientHeight,
        wrap() { return this; }, toArray() { return [this.lng, this.lat]; } };
    },
  };
  const frames = new Map();
  let id = 0, time = 100;
  t.mock.method(performance, 'now', () => time);
  function tick(ms) {
    time += ms;
    const callbacks = [...frames.values()];
    frames.clear();
    callbacks.forEach(callback => callback(time));
  }
  const globals = {
    document: Object.assign(new EventTarget(), { hidden: false, createElement: () => canvas }),
    window: { devicePixelRatio: 1 }, devicePixelRatio: 1, matchMedia: () => media,
    requestAnimationFrame(callback) { frames.set(++id, callback); return id; },
    cancelAnimationFrame: id => frames.delete(id),
    Path2D: class {
      lines = [];
      moveTo(x, y) { this.point = [x, y]; }
      lineTo(x, y) { this.lines.push([...this.point, x, y]); this.moveTo(x, y); }
    },
  };
  for (const [key, value] of Object.entries(globals)) {
    const prior = Object.getOwnPropertyDescriptor(globalThis, key);
    globalThis[key] = value;
    t.after(() => prior ? Object.defineProperty(globalThis, key, prior) : delete globalThis[key]);
  }
  return { map, strokes, canvas, frames, events, media, tick };
}

test('arrows interpolate travel components across north and the dateline before camera rotation', t => {
  const { map, strokes } = scene(t);
  const grid = waveVectors({ values: [1, 2, 3, 4] }, { values: [350, 10, 350, 10] });
  map.getBearing = () => 90;
  map.unproject = () => ({ lng: -179, lat: 0, wrap() { return this; }, toArray() { return [this.lng, this.lat]; } });
  const stop = drawWeatherArrows(map, { layer, grid });
  const [x, y, tx, ty] = strokes.at(-1).lines[0];
  assert.ok(tx > x && Math.abs(ty-y) < 1e-6, 'southbound train travels right on an east-up map');
  stop();
});

test('direction cues stay fine and get denser without motion, including after resize', t => {
  const { map, strokes, media, events, canvas } = scene(t);
  const stop = drawWeatherArrows(map, { layer, grid: uniform(10, 0) }, true);
  const moving = strokes.at(-1);
  const count = stroke => stroke.lines.filter(([x,,tx]) => tx-x >= 8).length;
  assert.ok(count(moving) >= 16, 'at least 16 small cues on 360 × 300');
  media.matches = true;
  media.dispatchEvent(new Event('change'));
  const still = strokes.at(-1);
  assert.ok(count(still) > count(moving));
  assert.ok(still.width <= 1.5 && strokes.at(-2).width <= 3);
  map.getCanvas().clientWidth = 720;
  events.dispatchEvent(new Event('resize'));
  assert.equal(canvas.width, 720);
  assert.ok(count(strokes.at(-1)) > count(still));
  stop();
});

test('flow ignores land, missing, invalid and calm cells rather than borrowing adjacent wind', t => {
  const { map, strokes, tick } = scene(t);
  for (const gap of [null, NaN, Infinity, 0]) {
    const grid = { values: [gap, 12, gap, 12], north: [0, 0, 0, 0] };
    const stop = drawWeatherFlow(map, false, layer, grid, ([lon]) => lon >= 181);
    tick(16);
    assert.ok(strokes.every(path => !path.lines.length), `gap: ${gap}`);
    stop();
  }
});

test('wind has dense tapered trails with bright leading edges, without per-frame unproject', t => {
  const { map, strokes, tick } = scene(t);
  t.mock.method(Math, 'random', () => 0.5);
  const stop = drawWeatherFlow(map, false, layer, uniform(14, 0));
  tick(16);
  const samples = map.samples;
  const head = strokes.at(-1);
  assert.ok(head.lines.length >= 620, 'dense coverage in a 360 × 300 viewport');
  assert.ok(head.width <= 1.5);
  const [tail, body] = strokes.slice(-3);
  assert.ok(tail.width < body.width && body.width < head.width);
  assert.ok(strokes.some(p => p.width > head.width && p.color !== head.color), 'dark casing');
  tick(16);
  assert.equal(map.samples, samples);
  const [x, y, tx, ty] = head.lines[0];
  const [nextX, nextY] = strokes.at(-1).lines[0];
  assert.ok(nextX > x && nextX < x+2 && nextY === y && ty === y && tx !== x);
  stop();
});

test('wave and swell motion shows direction only, even where blended directions reduce magnitude', t => {
  const { map, strokes, tick, canvas } = scene(t);
  t.mock.method(Math, 'random', () => 0.5);
  map.getBearing = () => 90;
  // Both travel east, which is up on this chart. The second field blends to
  // a shorter resultant than the first, but it still has no speed data.
  map.unproject = () => ({ lng: -179, lat: 0, wrap() { return this; } });
  const displacement = [];
  for (const [field, height, a, b] of [['wave', 0.2, 270, 270], ['swell', 6, 210, 330]]) {
    const grid = waveVectors({ values: Array(4).fill(height) }, { values: [a,b,a,b] });
    const stop = drawWeatherFlow(map, field, layer, grid);
    assert.equal(canvas.className, `${field}-flow`);
    tick(16);
    const [x, y] = strokes.at(-1).lines[0];
    tick(32);
    const [nx, ny] = strokes.at(-1).lines[0];
    assert.ok(Math.abs(nx-x) < 1e-6 && ny < y);
    displacement.push(y-ny);
    stop();
  }
  assert.ok(Math.abs(displacement[0]-displacement[1]) < 1e-6);
});

test('an empty or completely masked field never runs an idle animation loop', t => {
  const { map, frames } = scene(t);
  const stop = drawWeatherFlow(map, 'wave', layer, uniform(1, 0), () => true);
  assert.equal(frames.size, 0);
  stop();
});

test('reduced motion skips setup and pauses immediately; resume, pan and teardown keep only one loop', t => {
  const { map, canvas, media, frames, events, tick, strokes } = scene(t);
  media.matches = true;
  const stop = drawWeatherFlow(map, 'swell', layer, uniform(1, 0));
  assert.equal(frames.size, 0);
  assert.ok(canvas.hidden && !canvas.width && !map.samples);
  media.matches = false;
  media.dispatchEvent(new Event('change'));
  tick(16);
  assert.ok(strokes.some(path => path.lines.length));
  assert.equal(frames.size, 1);
  media.matches = true;
  media.dispatchEvent(new Event('change'));
  assert.ok(canvas.hidden && !frames.size && !strokes.length);
  media.matches = false;
  media.dispatchEvent(new Event('change'));
  events.dispatchEvent(new Event('movestart'));
  assert.ok(canvas.hidden && !frames.size);
  events.dispatchEvent(new Event('moveend'));
  assert.equal(frames.size, 1);
  document.hidden = true;
  document.dispatchEvent(new Event('visibilitychange'));
  assert.equal(frames.size, 0);
  stop();
  document.hidden = false;
  document.dispatchEvent(new Event('visibilitychange'));
  events.dispatchEvent(new Event('resize'));
  assert.equal(frames.size, 0);
});

test('strong wind replenishes the inlet edge without drawing a line across the chart', t => {
  const { map, strokes, tick } = scene(t, 180, 72);
  t.mock.method(Math, 'random', () => 0.5);
  const stop = drawWeatherFlow(map, 'wind', layer, uniform(35, 0));
  for (let i = 0; i < 12; i++) tick(50);
  assert.ok(strokes.at(-1).lines.some(([x]) => x < 24));
  assert.ok(strokes.every(path => path.lines.every(([x,,tx]) => Math.abs(tx-x) < 12)));
  stop();
});

test('reversing time changes active vectors without restarting particles or reprojecting', t => {
  const { map, strokes, tick, frames } = scene(t);
  t.mock.method(Math, 'random', () => 0.5);
  const stop = drawWeatherFlow(map, 'wind', layer, uniform(14, 0));
  tick(16);
  const [x, y] = strokes.at(-1).lines[0];
  const samples = map.samples;
  stop.update(uniform(0, 14));
  tick(16);
  const [turnedX, turnedY] = strokes.at(-1).lines[0];
  assert.equal(turnedX, x);
  assert.ok(turnedY < y);
  stop.update(uniform(14, 0));
  tick(16);
  const [nx, ny] = strokes.at(-1).lines[0];
  assert.ok(nx > x && ny === turnedY);
  assert.equal(map.samples, samples);
  assert.equal(frames.size, 1);
  stop.update(uniform(0,0));
  assert.equal(frames.size, 0);
  stop.update(uniform(14,0));
  assert.equal(frames.size, 1);
  stop();
});

test('boat current points southwest in both arrow and particle renderers', async t => {
  const origin = { field:'current', source:'Open-Meteo ECMWF/GFS + marine' };
  const raw = uniform(1.06, 1.06);
  const grid = decodeBoatGrid(origin, raw);
  assert.equal(decodeBoatGrid(origin, grid), grid);
  assert.equal(decodeBoatGrid({...origin,field:'wind'}, raw), raw);
  assert.equal(decodeBoatGrid({...origin,source:'Direct east/north'}, raw), raw);
  const { map, strokes, tick } = scene(t);
  t.mock.method(Math, 'random', () => .5);
  const arrows = drawWeatherArrows(map, {layer, grid});
  const [x,y,tx,ty] = strokes.at(-1).lines[0];
  assert.ok(tx < x && ty > y);
  arrows();
  const flow = drawWeatherFlow(map, 'current', layer, grid);
  tick(16);
  const [hx,hy] = strokes.at(-1).lines[0];
  tick(16);
  const [nx,ny] = strokes.at(-1).lines[0];
  assert.ok(nx < hx && ny > hy);
  flow();
});
