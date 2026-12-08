import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const context={URL};
if(fs.existsSync('public/chart-sources.js')) vm.runInNewContext(fs.readFileSync('public/chart-sources.js','utf8'),context);
const api=context.PalomaChartSources;
const base='https://boat.example:3000';
const raster={name:'Local chart',type:'tilelayer',format:'png',url:'/signalk/chart-tiles/coast/{z}/{x}/{y}',minzoom:0,maxzoom:18,bounds:[-180,-90,180,90]};
test('catalogue keeps stable resource identities and normalizes wrapped raster records',()=>{
 const rows=api.catalogue({coast:{value:raster},second:{...raster,name:'Second'}},base);
 assert.equal(rows[0].id,'coast');assert.equal(rows[0].available,true);assert.equal(rows[0].serverCached,true);
 assert.equal(rows[0].maxzoom,18);assert.equal(rows[0].name,'Local chart');
 assert.equal(api.tileURL(rows[0],3,2,4),base+'/signalk/chart-tiles/coast/3/2/4');
 assert.equal(rows[1].id,'second');
});
test('XYZ, TMS, explicit flipped rows and version query are deterministic',()=>{
 for(const [scheme,template,y] of [['xyz','{y}',2],['tms','{y}',5],['tms','{-y}',5]]){
  const c=api.catalogue({a:{...raster,url:'https://tiles.example/{z}/{x}/'+template+'.png?v=2',scheme}},base)[0];
  assert.equal(c.serverCached,false);assert.equal(api.tileURL(c,3,1,2),`https://tiles.example/3/1/${y}.png?v=2`);
  assert.equal(api.tileURL(c,3,-1,2),null);assert.equal(api.tileURL(c,19,1,2),null);
 }
});
test('bad charts stay visible with reasons and cannot generate requests',()=>{
 for(const change of [{format:'pbf'},{type:'mapstyleJSON'},{projection:'EPSG:4326'},{minzoom:20,maxzoom:2},
  {bounds:[1,4,0,3]},{url:'javascript:alert(1)'},{url:'https://user:password@tiles.example/{z}/{x}/{y}'},
  {url:'/tiles/{z}/{x}/{y}/{token}'},{url:'/tiles/{z}/{x}/{y}',scheme:'odd'}, {url:'/tiles/{z}/{x}'}]){
  const c=api.catalogue({a:{...raster,...change}},base)[0];
  assert.equal(c.available,false,JSON.stringify(change));assert.ok(c.reason);assert.equal(api.tileURL(c,3,1,2),null);
 }
 const c=api.catalogue({a:{...raster,type:'WMTS'}},base)[0];assert.equal(c.available,true);
});
test('persisted catalogue excludes credentials and never copies private metadata',()=>{
 const rows=api.catalogue({a:raster,b:{...raster,url:'https://tiles.example/{z}/{x}/{y}?token=private'},
  c:{...raster,headers:{Authorization:'secret'},remoteUrl:'private'}},base);
 assert.equal(rows[0].cacheable,true);assert.equal(rows[1].cacheable,false);
 const saved=api.persistable(rows);
 assert.equal(saved.length,2);assert.equal(JSON.stringify(saved).includes('private'),false);assert.equal(JSON.stringify(saved).includes('secret'),false);
 assert.equal(api.catalogue({a:{...raster,url:'/signalk/chart-tiles/../cache/{z}/{x}/{y}'}},base)[0].serverCached,false);
});
test('empty/malformed resources do not throw and zoom zero stays zero',()=>{
 assert.equal(api.catalogue(null,base).length,0);assert.equal(api.catalogue({a:null},base)[0].available,false);
 assert.equal(api.catalogue({a:{...raster,minzoom:0,maxzoom:0}},base)[0].maxzoom,0);
});
test('navionics preview zoom is capped so a watermarked hatch is never requested',()=>{
 const rows=api.catalogue({
  sonar:{...raster,url:'/signalk/chart-tiles/navionics-sonar/{z}/{x}/{y}',minzoom:3,maxzoom:18},
  plain:{...raster,url:'/signalk/chart-tiles/navionics/{z}/{x}/{y}',minzoom:3,maxzoom:18},
  cmap:{...raster,url:'/signalk/chart-tiles/c-map-metres/{z}/{x}/{y}',minzoom:1,maxzoom:18}
 },base);
 assert.equal(rows[0].maxzoom,18);assert.equal(rows[0].paintMax,16);
 assert.equal(api.tileURL(rows[0],16,1,2),base+'/signalk/chart-tiles/navionics-sonar/16/1/2');
 assert.equal(api.tileURL(rows[0],17,1,2),null);
 assert.equal(rows[1].paintMax,16);
 assert.equal(rows[2].paintMax,18);
 assert.ok(api.tileURL(rows[2],17,1,2));
 assert.equal(api.persistable(rows).find(c=>c.id==='sonar').paintMax,16);
});

test('Signal K styles have stable safe metadata and no raster tile URLs or region promise',()=>{
 const rows=api.catalogue({coast:{type:'mapstyleJSON',url:'/charts/styles/coast.json'},private:{type:'mapstyleJSON',url:'/chart?key=secret'}},base);
 assert.equal(rows[0].kind,'style');assert.equal(rows[0].available,true);assert.equal(rows[0].cacheable,false);
 assert.equal(api.tileURL(rows[0],2,0,0),null);
 assert.deepEqual(Array.from(api.persistable(rows),c=>c.id),['coast']);
 assert.equal(api.catalogue({coast:api.persistable(rows)[0]},base)[0].url,base+'/charts/styles/coast.json');
});

test('quick-switch pair never puts an online imagery preview on the helm',()=>{
 const rows=api.catalogue({
  'cad-charts':{...raster,name:'CAD Charts',url:'/signalk/chart-tiles/cad-charts/{z}/{x}/{y}',minzoom:1},
  'c-map-metres':{...raster,name:'C-MAP (metres)',url:'/signalk/chart-tiles/c-map-metres/{z}/{x}/{y}',minzoom:1},
  'navionics-sonar':{...raster,name:'Navionics SonarChart',url:'/signalk/chart-tiles/navionics-sonar/{z}/{x}/{y}',minzoom:3},
  'satellite-esri-world-imagery-online':{...raster,name:'Satellite',format:'jpg',
   url:'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',minzoom:1,maxzoom:19}
 },base);
 // The saved pair from last season still names the watermarked imagery source.
 const pair=api.resolvePair(rows,['navionics-sonar','satellite-esri-world-imagery-online'],'c-map-metres');
 assert.deepEqual(Array.from(pair),['navionics-sonar','c-map-metres']);
 for(const id of pair){const chart=rows.find(c=>c.id===id);assert.equal(chart.serverCached,true);}
 // A pair member the catalogue dropped is replaced by the chart on screen,
 // then by the deepest chart the boat serves (ties keep catalogue order).
 assert.deepEqual(Array.from(api.resolvePair(rows,['gone','gone'],'c-map-metres')),['c-map-metres','cad-charts']);
 // With nothing but imagery, the pair still resolves and never invents an id.
 assert.deepEqual(Array.from(api.resolvePair([rows[3]],['satellite-esri-world-imagery-online'],null)),
  ['satellite-esri-world-imagery-online','satellite-esri-world-imagery-online']);
 assert.deepEqual(Array.from(api.resolvePair([],['a','b'],null)),[]);
});
