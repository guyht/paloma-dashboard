import test from 'node:test'
import assert from 'node:assert/strict'
import { parseManifest, parseFrame, sample, timeline, preview, status, coverage } from '../src/weather-data.ts'

const base = 'https://boat.test/weather/manifest.json'
const run = '2026-12-01T12:00:00Z'
const raw = { v:1, source:'Test model', maxAgeMinutes:120, layers:{
  wind:{ run, bounds:[-82,7,-77,11], width:2,height:2, frames:[
    { valid:run, url:'wind-0.json' },{ valid:'2026-12-01T15:00:00Z',url:'wind-1.json' }
  ]}
}}
test('manifest validates distinct forecast and observed layers, frame order, HTTPS',()=>{
  const m=parseManifest(raw,base)
  assert.equal(m.layers.wind.frames[0].url,'https://boat.test/weather/wind-0.json')
  assert.equal(m.layers.wind.kind,'forecast')
  assert.throws(()=>parseManifest({...raw,layers:{wind:{...raw.layers.wind,frames:raw.layers.wind.frames.toReversed()}}},base))
  assert.throws(()=>parseManifest({...raw,layers:{wind:{...raw.layers.wind,frames:[{valid:run,url:'javascript:1'}]}}},base))
  assert.throws(()=>parseManifest({...raw,layers:{wind:{...raw.layers.wind,width:10000}}},base))
})
test('bilinear wind components, outside and land mask, nodata distinct from covered zero',()=>{
  const layer=parseManifest(raw,base).layers.wind
  const grid=parseFrame({values:[0,2,0,2],north:[0,0,2,2]},layer)
  assert.deepEqual(sample(layer,grid,-79.5,9),[1,1])
  assert.deepEqual(sample(layer,grid,-82,11),[0,0])
  assert.equal(sample(layer,grid,-83,9),null)
  const masked=parseFrame({values:[0,2,null,2],north:[0,0,null,2]},layer)
  assert.equal(sample(layer,masked,-79.5,9),null)
  assert.deepEqual(sample(layer,masked,-82,11),[0,0])
})
test('forecast interpolation requires a suitable gap; observed steps snap to actual timestamp',()=>{
  const layer=parseManifest(raw,base).layers.wind
  assert.deepEqual(timeline(layer,0.5),{a:0,b:1,mix:0.5,valid:Date.parse('2026-12-01T13:30:00Z')})
  const observed={...layer,kind:'observed'}
  assert.equal(timeline(observed,0.5).valid,Date.parse(run))
  assert.equal(timeline(observed,1).valid,Date.parse('2026-12-01T15:00:00Z'))
})
test('preview deterministic/provenance, real staleness, point coverage and lightning',()=>{
  const p=preview()
  assert.equal(p.preview,true)
  assert.deepEqual(Object.keys(p.layers),['wind','gust','wave','current','pressure','precip'])
  assert.equal(status(p,p.layers.wind,0),'Synthetic preview')
  const m=parseManifest(raw,base)
  assert.equal(status(m,m.layers.wind,Date.parse(run)+121*60000),'Stale forecast')
  assert.equal(coverage(m.layers.wind,[-85,8,-83,10]),false)
  assert.equal(coverage(m.layers.wind,[278,8,280,10]),true)
  const g=parseManifest({v:1,source:'GLM',maxAgeMinutes:30,layers:{lightning:{bounds:[-82,7,-77,11],frames:[{valid:run,url:'strikes.json'}]}}},base).layers.lightning
  assert.equal(g.kind,'observed')
  assert.throws(()=>parseFrame({points:[[-80,9,'not-a-date']]},g,Date.parse(run)))
  assert.deepEqual(parseFrame({points:[]},g,Date.parse(run)),{points:[]})
})

test('pressure and precip grids carry their own physical ranges',()=>{
  const manifest=parseManifest({v:1,source:'Open-Meteo',maxAgeMinutes:120,layers:{
    pressure:{run,bounds:[-82,7,-77,11],width:2,height:2,frames:[{valid:run,url:'p.json'}]},
    precip:{run,bounds:[-82,7,-77,11],width:2,height:2,frames:[{valid:run,url:'r.json'}]}
  }},base)
  const pressure=manifest.layers.pressure
  assert.equal(pressure.kind,'forecast')
  assert.equal(pressure.width,2)
  assert.deepEqual(Array.from(parseFrame({values:[1004,1012,1020,1028]},pressure).values),[1004,1012,1020,1028])
  // A pressure grid is scalar: no north component is invented.
  assert.equal('north' in parseFrame({values:[1004,1012,1020,1028]},pressure),false)
  assert.throws(()=>parseFrame({values:[1004,1012,1020,5000]},pressure))
  assert.throws(()=>parseFrame({values:[1004,1012,1020,865]},pressure))
  const precip=manifest.layers.precip
  assert.deepEqual(Array.from(parseFrame({values:[0,0.5,2,20]},precip).values),[0,0.5,2,20])
  assert.throws(()=>parseFrame({values:[0,0.5,2,-1]},precip))
})
