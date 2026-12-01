import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const source = fs.existsSync('public/charts.js') ? fs.readFileSync('public/charts.js', 'utf8') : '';
function setup() {
  const context = vm.createContext({Intl, Date, console});
  vm.runInContext(source, context);
  const overlay = {innerHTML: ''};
  const svg = {clientWidth: 600, clientHeight: 240, style: {}, attrs: {}, innerHTML: '',
    setAttribute(k,v) { this.attrs[k] = v; }, getAttribute(k) {return this.attrs[k];},
    querySelector() {return overlay;}, getBoundingClientRect() {return {left:0,width:600};}};
  return {charts:context.PalomaCharts,svg,overlay};
}
const options = {from:0,to:6000,resolutionMs:1000,series:[{name:'Solar',unit:'W',points:[[0,0],[1000,2],[2000,null],[3000,3],[6000,5]]}]};
test('line chart preserves null and long gaps and labels values and units', () => {
  const {charts,svg} = setup();
  assert.ok(charts, 'PalomaCharts global exists');
  charts.line(svg, {...options,nightRanges:[[500,1500]]});
  assert.match(svg.innerHTML,/data-night/);
  assert.match(svg.innerHTML,/Solar/);
  assert.match(svg.innerHTML,/W/);
  const path = svg.innerHTML.match(/data-series="0"[^>]*d="([^"]*)"/)[1];
  assert.equal((path.match(/M/g)||[]).length,3);
  assert.equal(svg.attrs['data-interactive-chart'],'true');
  assert.equal(svg.style.touchAction,'pan-y');
});
test('null data is unavailable while zero remains a real point', () => {
  const {charts,svg} = setup();
  charts.line(svg,{...options,series:[{name:'SOC',unit:'%',points:[[0,null],[1000,NaN]]}]});
  assert.match(svg.innerHTML,/No history available/);
  charts.line(svg,{...options,series:[{name:'SOC',unit:'%',points:[[0,0]]}]});
  assert.doesNotMatch(svg.innerHTML,/No history available/);
});
test('inspection samples real timestamps, escapes text, and does not fill gaps', () => {
  const {charts,svg,overlay} = setup();
  charts.line(svg,{...options,series:[...options.series,{name:'<Voltage>',unit:'V',axis:'right',points:[[0,24],[6000,25]]}]});
  svg.onkeydown({key:'ArrowRight',preventDefault(){}});
  assert.match(overlay.innerHTML,/Solar: 0 W/);
  assert.match(overlay.innerHTML,/&lt;Voltage&gt;: 24 V/);
  svg.onkeydown({key:'ArrowRight',preventDefault(){}});
  assert.match(overlay.innerHTML,/Solar: 2 W/);
  assert.match(overlay.innerHTML,/&lt;Voltage&gt;: unavailable/);
  svg.onkeydown({key:'ArrowRight',preventDefault(){}});
  assert.match(overlay.innerHTML,/Solar: unavailable/);
});
test('bars preserve missing production and show legitimate zero and partial day', () => {
  const {charts,svg,overlay} = setup();
  charts.bars(svg,{days:[{start:0,label:'Mon',productionKWh:null,consumptionKWh:0,partial:true}]});
  assert.match(svg.innerHTML,/Mon<\/text>/);
  assert.match(svg.innerHTML,/\(partial\)/);
  assert.equal((svg.innerHTML.match(/data-bar=/g)||[]).length,1);
  svg.onkeydown({key:'ArrowRight',preventDefault(){}});
  assert.match(overlay.innerHTML,/Known production: unavailable/);
  assert.match(overlay.innerHTML,/Consumption: 0 kWh/);
});
test('repeated rendering replaces pointer handlers and supports dual axes', () => {
  const {charts,svg} = setup();
  charts.line(svg,options);
  const old = svg.onpointermove;
  charts.line(svg,{...options,series:[...options.series,{name:'SOC',unit:'%',axis:'right',minSpan:10,points:[[0,90],[1000,90]]}]});
  assert.notEqual(svg.onpointermove,old);
  assert.match(svg.innerHTML,/data-axis="right"/);
  assert.doesNotMatch(svg.innerHTML,/NaN|Infinity/);
  charts.bars(svg,{days:[]});
  assert.match(svg.innerHTML,/No history available/);
});

test('incomplete daily bars show recorded subtotals and coverage rather than blank totals', () => {
  const {charts,svg,overlay} = setup();
  charts.bars(svg,{days:[{label:'Yesterday',productionKWh:6.29,productionSource:'counter',
    consumptionKWh:null,recordedConsumptionKWh:5,consumptionCoverage:.77}]});
  assert.equal((svg.innerHTML.match(/data-bar=/g)||[]).length,2);
  assert.match(svg.innerHTML,/\(recorded\)/);
  svg.onkeydown({key:'ArrowRight',preventDefault(){}});
  assert.match(overlay.innerHTML,/Solar: 6.29 kWh.*controller/);
  assert.match(overlay.innerHTML,/Consumption: 5 kWh.*77%/);
});

test('inspection text uses matching series and bar colours, preserving accessible labels',()=>{
 const {charts,svg,overlay}=setup();
 charts.line(svg,{...options,series:[{...options.series[0],color:'#12abcd'},{name:'Load',color:'#fedcba',unit:'W',points:[[0,1]]}]});
 svg.onkeydown({key:'ArrowRight',preventDefault(){}});
 assert.match(overlay.innerHTML,/style="fill:#12abcd"[^>]*>Solar:/);
 assert.match(overlay.innerHTML,/style="fill:#fedcba"[^>]*>Load:/);
 assert.match(svg.attrs['aria-label'],/Solar: 0 W; Load: 1 W/);
 charts.bars(svg,{days:[{label:'Today',productionKWh:2,consumptionKWh:3}]});svg.onkeydown({key:'ArrowRight',preventDefault(){}});
 assert.match(overlay.innerHTML,/style="fill:var\(--cy, #55d9e8\)"[^>]*>Known production:/);
 assert.match(overlay.innerHTML,/style="fill:var\(--am, #f5ba62\)"[^>]*>Consumption:/);
});
test('production stacks solar engine and generator with shared x and individual inspection values',()=>{
 const {charts,svg,overlay}=setup();
 charts.bars(svg,{days:[{label:'Today',productionKWh:2,engineChargingKWh:3,generatorChargingKWh:4,consumptionKWh:5}]});
 assert.match(svg.innerHTML,/data-source="engine"/);assert.match(svg.innerHTML,/data-source="generator"/);
 const rects=[...svg.innerHTML.matchAll(/<rect[^>]*data-source="(solar|engine|generator)"[^>]*>/g)].map(m=>m[0]);
 assert.equal(rects.length,3);
 const n=(r,k)=>Number(r.match(new RegExp(' '+k+'="([^"]+)"'))[1]);
 assert.ok(rects.every(r=>n(r,'x')===n(rects[0],'x')));
 assert.ok(Math.abs(n(rects[1],'y')+n(rects[1],'height')-n(rects[0],'y'))<.001);
 assert.ok(Math.abs(n(rects[2],'y')+n(rects[2],'height')-n(rects[1],'y'))<.001);
 svg.onkeydown({key:'ArrowRight',preventDefault(){}});
 assert.match(overlay.innerHTML,/Engine: 3 kWh/);assert.ok(overlay.innerHTML.includes('Gen/shore: 4 kWh'));
 assert.match(overlay.innerHTML,/Known production: 9 kWh/);
 charts.bars(svg,{days:[{label:'Yesterday',productionKWh:2,consumptionKWh:5}]});
 svg.onkeydown({key:'ArrowRight',preventDefault(){}});assert.match(overlay.innerHTML,/Engine: unavailable/);
});
test('history coverage stays explicit even above baseline eligibility threshold',()=>{
 const {charts,svg,overlay}=setup();
 charts.bars(svg,{days:[{label:'Yesterday',productionKWh:6,productionCoverage:1,consumptionKWh:9,consumptionCoverage:.95}]});
 svg.onkeydown({key:'ArrowRight',preventDefault(){}});
 assert.match(overlay.innerHTML,/Consumption: 9 kWh.*95% coverage/);
 assert.match(overlay.innerHTML,/Solar: 6 kWh.*100% coverage/);
});
