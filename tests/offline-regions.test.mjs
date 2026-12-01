import test from 'node:test';
import assert from 'node:assert/strict';
import { regionPlan, saveTiles } from '../public/offline-regions.js';

const chart = { available:true, serverCached:true, cacheable:true, minzoom:0, maxzoom:18, bounds:[0, 0, 90, 80] };
const url = (_, z, x, y) => 'https://boat.example/' + [z, x, y].join('/');
test('saved area clips to source coverage, handles tile edges and rejects oversized requests before enumeration', () => {
  const result = regionPlan([-5, -5, 90, 80], 0, 2, chart, url);
  assert.deepEqual(result.bbox, {minLon:0, minLat:0, maxLon:90, maxLat:80});
  assert.equal(result.urls.length, 4);
  assert.equal(new Set(result.urls).size, 4);
  assert.throws(() => regionPlan([-5,-5,90,80], 1, 18, chart, url), /5,000/);
  assert.throws(() => regionPlan([0,-10,1,-4], 1, 1, chart, url), /does not cover/);
  assert.throws(() => regionPlan([-181,0,-170,1], 1, 1, chart, url), /date line/);
  assert.throws(() => regionPlan([0,0,1,1], 1, 1, {...chart,kind:'style'}, url), /raster/);
});
test('resume requests only missing tiles, rejects bad image bodies and counts durable writes', async () => {
  const cache = { stored:new Set(['a']), async keys() {return [...this.stored].map(url => ({url}));},
    async put(url) {this.stored.add(url);} };
  const hits = [], progress = [];
  const load = async url => {
    hits.push(url);
    return new Response(url, {headers:{'content-type':url === 'html' ? 'text/html' : 'image/png'}});
  };
  const decode = async r => { if ((await r.text()) === 'broken') throw Error('undecodable'); };
  const result = await saveTiles(cache, ['a','b','broken','html'], new AbortController().signal,
    (n, failed) => progress.push([n,failed]), load, decode);
  assert.equal(result.saved, 2); assert.equal(result.failed, 2);
  assert.deepEqual(hits,['b','broken','html']); assert.deepEqual([...cache.stored],['a','b']);
  assert.deepEqual(progress.at(-1),[2,2]);
});
