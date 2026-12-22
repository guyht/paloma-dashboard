import test from 'node:test';
import assert from 'node:assert/strict';
import { windBracket, windAt } from '../src/wind-interpolation.ts';

const hour = 3600000;
function series(hours) {
  return {
    width: 2, height: 2, bounds: [0,0,1,1],
    frames: hours.map(h => ({ valid: new Date(h * hour).toISOString() })),
  };
}
const layer = series([0,3,6]);
const a = { layer, index: 0, grid: { values: [-2, 10, null, 3], north: [-10, 0, 3, 4] } };
const b = { layer, index: 1, grid: { values: [2, -10, 4, 5], north: [-10, 0, 3, null] } };

test('cross north, cancel opposing vectors, and preserve masks in both directions', () => {
  for (const h of [1.5, 2.25, 1.5, 0.75]) {
    const grid = windAt(a, b, h * hour);
    assert.deepEqual(grid.values, [-2 + 4*h/3, 10 - 20*h/3, null, null]);
    assert.deepEqual(grid.north, [-10,0,null,null]);
  }
  assert.equal(windAt(a,b,0), a.grid);
  assert.equal(windAt(a,b,3*hour), b.grid);
});

test('require adjacent frames from the same publication and compatible geometry', () => {
  const time = hour;
  for (const other of [
    { ...b, layer: { ...layer } },
    { ...b, layer: { ...layer, run: 'next run' } },
    { ...b, index: 2 },
    { ...b, grid: { values: [2], north: [4] } },
    { ...b, grid: { values: b.grid.values } },
  ]) assert.equal(windAt(a, other, time), undefined);
  assert.equal(windAt(a,b,4*hour), undefined);
});

test('permit a confirmed change of cadence, never a lone gap or extrapolation', () => {
  const mixed = series([0,1,2,5,6,9,12]);
  assert.equal(windBracket(mixed, 3*hour), undefined);
  assert.equal(windBracket(mixed, 13*hour), undefined);
  assert.deepEqual(windBracket(mixed, 5*hour), [3,3]);
  assert.deepEqual(windBracket(mixed, 8*hour), [4,5]);
  assert.deepEqual(windBracket(mixed, 10*hour), [5,6]);
  mixed.cadenceMinutes = 60;
  assert.equal(windBracket(mixed, 10*hour), undefined);
});

import { registerHooks } from 'node:module';
const hooks = registerHooks({
  resolve(id, context, next) {
    if (id === './weather-coast') return next('data:text/javascript,export const clearForecastOverLand = undefined');
    return next(/^\.\/[^.]+$/.test(id) ? id + '.ts' : id, context);
  },
});
const { refreshPublication, samePublication, loadFrame, fieldImage } = await import('../src/weather.ts');
hooks.deregister();

test('identical runless JSON starts a new publication and cannot recover another instance’s archived grid', async t => {
  const wind = { ...layer, origin: { source:'test', field:'wind', manifest:'https://helm.invalid/weather/manifest.json' },
    frames: [{ valid: layer.frames[0].valid, url:'https://helm.invalid/weather/wind/shared.json' }] };
  const feed = { layers: { wind } };
  const previous = globalThis.caches;
  const stale = Response.json({ values:[5,5,5,5], north:[1,1,1,1] });
  globalThis.caches = { open: async () => ({match: async () => stale.clone()}) };
  t.after(() => previous ? globalThis.caches = previous : delete globalThis.caches);
  t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 503 }));
  await assert.rejects(loadFrame(wind, 0, new AbortController().signal), /Forecast request failed/);
  assert.equal(samePublication(feed, structuredClone(feed)), false);
  wind.run = '2026-01-01T12:00:00Z';
  assert.equal(samePublication(feed, structuredClone(feed)), true);
});

test('3×3 live wind raster uses endpoint-centred samples and clears the full missing middle cell', () => {
  const calls = [];
  const ctx = {
    createImageData: () => ({data:new Uint8ClampedArray(36)}), putImageData() {},
    drawImage: (...args) => calls.push(args), clearRect: (...args) => calls.push(args),
  };
  const live = { cells: { getContext: () => ctx }, surface: { getContext: () => ctx } };
  const coast = { mask: () => ({canvas:{width:768,height:384}}) };
  const grid = { values:Array(9).fill(10), north:Array(9).fill(0) };
  grid.north[4] = null;
  fieldImage({ ...layer, width:3, height:3 }, grid, 'wind', false, coast, live);
  assert.deepEqual(calls[0].slice(1), [.5,.5,2,2,0,0,768,384]);
  assert.deepEqual(calls[1], [192,96,384,192]);
});

test('new lightning scans retain the identical wind model, but never a runless layer', () => {
  const wind = { ...layer, run: '2026-12-21T00:00:00Z', origin: { field:'wind', modified:'old' } };
  const current = { layers: { wind, gust: { ...layer } }, lightning: { frames: [{valid:1}] } };
  const next = structuredClone(current);
  next.lightning.frames[0].valid = 2;
  const refreshed = refreshPublication(current, next);
  assert.equal(refreshed.lightning.frames[0].valid, 2);
  assert.equal(refreshed.layers.wind, wind);
  assert.notEqual(refreshed.layers.gust, current.layers.gust);
  next.layers.wind.frames[1].url = 'different.json';
  assert.notEqual(refreshPublication(current, next).layers.wind, wind);
});


test('a same-run correction invalidates the previous wind grid even at a reused URL', async t => {
  const baseURI = 'https://helm.invalid/';
  const url = baseURI + 'weather/wind/shared.json';
  const wind = { ...layer, run:'2026-12-21T00:00:00Z',
    frames:[{valid:layer.frames[0].valid,url}],
    origin:{source:'test',field:'wind',manifest:baseURI+'weather/manifest.json',modified:'Mon, 21 Dec 2026 00:00:00 GMT'} };
  const current = {source:'test',layers:{wind}};
  const next = structuredClone(current);
  next.layers.wind.origin.modified = 'Mon, 21 Dec 2026 01:00:00 GMT';
  const refreshed = refreshPublication(current,next);
  assert.equal(refreshed.layers.wind,next.layers.wind);
  const {enableFrameReuse,readyFrame}=await import('../src/weather.ts');
  const {rememberGrid,warmKey}=await import('../src/forecast-cache.ts');
  const prevLocation=globalThis.location, prevDocument=globalThis.document;
  globalThis.location={origin:new URL(baseURI).origin};
  globalThis.document={baseURI};
  t.after(()=>{globalThis.location=prevLocation;globalThis.document=prevDocument});
  enableFrameReuse(current);
  enableFrameReuse(refreshed);
  await rememberGrid(warmKey(wind,0),{values:[1,1,1,1]});
  assert.equal(readyFrame(refreshed.layers.wind,0),undefined);
  t.mock.method(globalThis,'fetch',async()=>Response.json({values:[9,9,9,9],north:[1,1,1,1]},
    {headers:{'Last-Modified':'Mon, 21 Dec 2026 00:50:00 GMT'}}));
  const grid = await loadFrame(refreshed.layers.wind,0,new AbortController().signal);
  assert.equal(grid.values[0],9);
});

test('blend set across slack, scalar heights and wave origins through north without crossing runs', async () => {
  const {forecastAt} = await import('../src/wind-interpolation.ts');
  const time = hour * 1.5;
  assert.equal(forecastAt('current', a, b, time).values[1], 0);
  assert.equal(forecastAt('current', a, b, time).north[2], null);
  const left = {...a,grid:{values:[350,10,270,null]}};
  const right = {...b,grid:{values:[10,350,90,40]}};
  assert.deepEqual(forecastAt('waveDirection', left, right, time).values, [0,0,null,null]);
  assert.deepEqual(forecastAt('swell', left, right, time).values, [180,180,180,null]);
  assert.equal(forecastAt('current', a, {...b,layer:{...layer}}, time), undefined);
});
