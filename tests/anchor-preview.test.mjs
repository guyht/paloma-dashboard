import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { test } from 'node:test';

const scope = vm.createContext({ Date, AbortController, setTimeout, clearTimeout });
vm.runInContext(fs.readFileSync(new URL('../public/anchor.js', import.meta.url), 'utf8'), scope);
const { createPreview, geometryApplyUnavailable } = scope.PalomaAnchor;
const current = () => ({ usable: true, fix: true, identity: 'server:vessel', notification: 'normal',
  snapshot: { on: true, position: { lat: 9, lon: -80 }, zone: { type: 'circle', radius: 40 } } });
const plain = v => JSON.parse(JSON.stringify(v));

test('editing changes only a local draft and never provides a live Apply', () => {
  const c = current(), p = createPreview();
  assert.equal(p.start(c), true);
  assert.equal(p.move({ lat: 9.0001, lon: -80 }), true);
  assert.equal(p.resize(55), true);
  assert.deepEqual(plain(p.draft.position), { lat: 9.0001, lon: -80 });
  assert.equal(p.draft.zone.radius, 55);
  assert.equal(p.original.zone.radius, 40);
  assert.equal(c.snapshot.zone.radius, 40);
  assert.match(geometryApplyUnavailable, /Signal K.*atomic/i);
  assert.equal(p.apply, undefined);
  p.cancel(); assert.equal(p.draft, null);
});

test('sector and polygon drafts preserve exact geometry and reject resize', () => {
  for (const zone of [{ type: 'sector', radius: 40, startAngle: 300, endAngle: 60 },
                      { type: 'polygon', vertices: [{bearing: 0,distance: 20},{bearing: 120,distance: 25},{bearing: 240,distance: 30}] }]) {
    const c = current(), p = createPreview(); c.snapshot.zone = zone;
    assert.equal(p.start(c), true); assert.equal(p.move({ lat: 9.0001, lon: -80 }), true);
    assert.equal(p.resize(80), false); assert.deepEqual(plain(p.draft.zone), zone);
  }
});

test('stale, unsafe or changed authority clears a draft; heartbeat does not', () => {
  for (const edit of [c => c.usable=false,c => c.fix=false,c => c.notification='warn',
                      c => c.notification='alarm',c => c.notification=null,c => c.identity='different',
                      c => c.snapshot.on=false,c => c.snapshot.zone.radius=35,c => c.snapshot.position.lon=-81]) {
    const c = current(), p = createPreview();
    assert.equal(p.start(c), true);
    assert.equal(p.check({...c,heartbeat: 2}), true);
    edit(c); assert.equal(p.check(c), false); assert.equal(p.draft,null);
  }
});

test('invalid chart coordinates or radii do not mutate the draft', () => {
  const p=createPreview(); p.start(current());
  assert.equal(p.move({lat: 100, lon: -80}),false);
  assert.equal(p.move({lat: 9, lon: 185}),false);
  for(const r of [0,-1,NaN,Infinity]) assert.equal(p.resize(r),false);
  assert.equal(p.draft.zone.radius,40);
});

test('legacy geometry commands cannot reach the plugin even with a usable watch', async () => {
  let calls = 0;
  const a=scope.PalomaAnchor.create({now:()=>1000,fetcher:async()=>{calls++;throw new Error('unexpected request');}});
  a.observe('navigation.anchor.state', 'on', 1000, 'hoekens-anchor-alarm');
  a.observe('navigation.anchor.position', {latitude:9,longitude:-80}, 1000, 'hoekens-anchor-alarm');
  a.observe('navigation.anchor.watchZone', {type:'circle',radius:40}, 1000, 'hoekens-anchor-alarm');
  assert.equal(a.usable(),true);
  assert.equal(await a.command('setZone',{position:{latitude:9,longitude:-80},zone:{type:'circle',radius:60}}),false);
  assert.equal(calls,0);
  assert.equal(a.pending,null);
  assert.equal(a.snapshot.zone.radius,40);
});
