import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const context = vm.createContext({Intl, Date});
if (fs.existsSync(new URL('../public/energy.js', import.meta.url))) vm.runInContext(fs.readFileSync(new URL('../public/energy.js', import.meta.url), 'utf8'), context);
const E = context.PalomaEnergy;
const hour = 3600000, day = 24 * hour;
const start = Date.parse('2026-11-09T00:00:00-05:00');
const now = start + 7 * day + 12 * hour;
function buckets(value, end = now) { const rows=[]; for(let t=start;t<end;t+=hour) rows.push([t, typeof value === 'function' ? value(t) : value]); return rows; }
function analyse(production=buckets(1000), consumption=buckets(500), options={}) {return E.analyse({from:start,to:now,resolutionMs:hour,production,consumption,...options},now);}
function near(value, expected) {assert.ok(Math.abs(value-expected)<1e-9, `${value} != ${expected}`);}
test('boat midnight and clipped fixed-clock nights ignore host timezone', () => {
 assert.ok(E, 'PalomaEnergy API exists');
 assert.equal(E.timeZone,'America/Panama');
 assert.equal(E.dayStart(Date.parse('2026-11-10T03:00:00Z')),start);
 assert.equal(typeof E.dayLabel(start),'string');
 const ranges=E.nightRanges(start+6*hour,start+25*hour);
 assert.equal(JSON.stringify(ranges),JSON.stringify([[start+6*hour,start+7*hour],[start+23*hour,start+25*hour]]));
});
test('integrates seven full days and partial today; averages split clock day and night',()=>{
 const result=analyse(); assert.equal(result.days.length,8);
 near(result.days[0].productionKWh,24); near(result.days[0].consumptionKWh,12);
 near(result.days[0].productionCoverage,1); assert.equal(result.days[0].partial,false);
 near(result.today.productionKWh,12); assert.equal(result.days[7].partial,true);
 near(result.averages.one.dayKWh,8); near(result.averages.one.nightKWh,4); near(result.averages.one.totalKWh,12);
 assert.equal(result.averages.seven.days,7);
 near(result.forecast.productionKWh,24); near(result.forecast.baselineKWh,12); near(result.forecast.balanceKWh,12); assert.equal(result.forecast.sampleDays,7);
});
test('missing buckets and nulls never bridge gaps or turn into zero',()=>{
 const consumption=buckets(500).filter(([t])=>t!==start+day+hour);
 consumption.find(([t])=>t===start+day+2*hour)[1]=null;
 consumption.find(([t])=>t===start+day+3*hour)[1]=null;
 const r=analyse(buckets(1000),consumption);
 assert.equal(r.days[1].consumptionKWh,null); near(r.days[1].consumptionCoverage,21/24);
 assert.equal(r.averages.seven.days,6);
 const missingYesterday=buckets(500).filter(([t])=>t<start+6*day || t>=start+7*day);
 assert.equal(analyse(buckets(1000),missingYesterday).averages.one,null);
});
test('zero power is valid including morning forecast and overnight consumption',()=>{
 const r=analyse(buckets(t=>(t-E.dayStart(t))/hour>=12?1000:0),buckets(0));
 near(r.today.productionKWh,0); near(r.today.consumptionKWh,0);
 near(r.forecast.productionKWh,12); near(r.forecast.baselineKWh,0); near(r.averages.one.totalKWh,0);
});
test('clips buckets to query edges and now, sorts and deduplicates observations',()=>{
 const from=start+30*60000, stop=start+2*hour+30*60000;
 const r=E.analyse({from,to:start+4*hour,resolutionMs:hour,production:[[start+hour,1000],[start,1000],[start+hour,2000],[start+2*hour,1000],[NaN,1000],[start+3*hour,1000]],consumption:[]},stop);
 near(r.today.productionCoverage,2/2.5); assert.equal(r.today.productionKWh,null); // Missing first half hour of the elapsed calendar day.
 const full=E.analyse({from:start,to:stop,resolutionMs:hour,production:[[start+hour,1000],[start,1000],[start+hour,2000],[start+2*hour,1000]],consumption:[]},stop);
 near(full.today.productionKWh,3.5); near(full.today.productionCoverage,1);
});
test('unavailable elapsed solar or unmatched historical remaining coverage prevents forecasts',()=>{
 assert.equal(analyse([]).forecast,null);
 const prod=buckets(1000).filter(([t])=>(t-E.dayStart(t))/hour<12 || t>=start+7*day);
 assert.equal(analyse(prod).forecast,null);
 const r=analyse([],[]); assert.equal(r.averages.seven,null); assert.equal(r.today.productionKWh,null);
});
test('forecast solar samples and typical-use baseline use their own complete history',()=>{
 const production=buckets(1000).filter(([t])=>t>=start+day);
 const consumption=buckets(t=>t<start+day?1000:500);
 const r=analyse(production,consumption);
 assert.equal(r.forecast.sampleDays,6);
 near(r.forecast.baselineKWh,96/7);
 const missingLoad=buckets(500).filter(([t])=>t<start+day || t>=start+7*day);
 assert.equal(analyse(buckets(1000),missingLoad).forecast.sampleDays,7);
});
test('splits buckets across midnight and night boundary without double counting',()=>{
 const from=start+7*day;
 const r=E.analyse({from:from-30*60000,to:from+hour,resolutionMs:hour,production:[[from-30*60000,1000],[from+30*60000,2000]],consumption:[]},from+hour);
 near(r.today.productionKWh,1.5); near(r.today.productionCoverage,1);
});
test('solar counters override incomplete history, including genuine zero, without filling gaps',()=>{
 const production=buckets(1000).filter(([t])=>t<start+7*day || t>=start+7*day+2*hour);
 const r=analyse(production,buckets(500),{todayProductionKWh:1.49,yesterdayProductionKWh:6.29});
 near(r.today.productionKWh,1.49); near(r.today.productionCoverage,1);
 near(r.today.productionHistoryCoverage,10/12); near(r.today.recordedProductionKWh,10);
 assert.equal(r.today.productionSource,'counter'); near(r.days[6].productionKWh,6.29);
 near(r.forecast.productionKWh,13.49); near(r.forecast.coverage,1);
 const zero=analyse(production,buckets(500),{todayProductionKWh:0});
 assert.equal(zero.today.productionKWh,0); near(zero.forecast.productionKWh,12);
 for (const invalid of [null,undefined,NaN,Infinity,-1,'0']) {
  assert.equal(analyse(production,buckets(500),{todayProductionKWh:invalid}).today.productionKWh,null);
 }
});
test('yesterday exposes recorded day and night subtotals but remains excluded from averages',()=>{
 const yesterday=start+6*day;
 const consumption=buckets(500).filter(([t])=>t<yesterday+8*hour || t>=yesterday+14*hour);
 const r=analyse(buckets(1000),consumption);
 assert.equal(r.days[6].consumptionKWh,null); near(r.days[6].recordedConsumptionKWh,9);
 const one=r.averages.one;
 assert.equal(one.complete,false); near(one.coverage,18/24); near(one.dayCoverage,10/16); near(one.nightCoverage,1);
 near(one.dayKWh,5); near(one.nightKWh,4); near(one.totalKWh,9);
 assert.equal(r.averages.seven.days,6); near(r.forecast.baselineKWh,12);
 const onlyIncomplete=analyse(buckets(1000),consumption.filter(([t])=>t>=yesterday));
 assert.equal(onlyIncomplete.averages.seven,null); assert.equal(onlyIncomplete.forecast,null);
});
test('negative DC power remains a gap and counters never qualify incomplete historical solar',()=>{
 const yesterday=start+6*day;
 const consumption=buckets(500).map(([t,w])=>[t,t>=yesterday && t<yesterday+6*hour?-10000:w]);
 const production=buckets(1000).filter(([t])=>t<yesterday || t>=yesterday+6*hour);
 const r=analyse(production,consumption,{yesterdayProductionKWh:6.29});
 near(r.days[6].consumptionCoverage,18/24); near(r.days[6].recordedConsumptionKWh,9);
 near(r.days[6].productionKWh,6.29); near(r.days[6].recordedProductionKWh,18);
 assert.equal(r.forecast.sampleDays,6); assert.equal(r.averages.seven.days,6);
 const absent=analyse([],[]);
 assert.equal(absent.today.recordedProductionKWh,null); assert.equal(absent.today.recordedConsumptionKWh,null);
 assert.equal(absent.averages.one,null);
 const zero=analyse(buckets(0),buckets(0)); assert.equal(zero.today.recordedProductionKWh,0); assert.equal(zero.averages.one.complete,true);
});
test('charging sources integrate independently without changing solar forecast',()=>{
 const r=analyse(buckets(1000),buckets(500),{engineCharging:buckets(200),generatorCharging:buckets(300)});
 near(r.days[0].engineChargingKWh,4.8);near(r.days[0].generatorChargingKWh,7.2);
 near(r.days[0].recordedEngineChargingKWh,4.8);near(r.days[0].engineChargingCoverage,1);
 near(r.forecast.productionKWh,24);
 const gaps=analyse(buckets(1000),buckets(500),{engineCharging:[],generatorCharging:buckets(0)});
 assert.equal(gaps.days[0].engineChargingKWh,null);assert.equal(gaps.days[0].recordedEngineChargingKWh,null);
 assert.equal(gaps.days[0].generatorChargingKWh,0);near(gaps.days[0].productionKWh,24);
});
test('charger derivation requires aligned measurements and complete outputs',()=>{
 const x=E.chargingSeries({generatorRun:[[0,1],[300000,0],[600000,.5],[900000,1]],
 charger1W:[[0,100],[900000,null]],charger2W:[[0,200]],
 charger1V:[[900000,26]],charger1A:[[900000,10]],charger2V:[[900000,26]],charger2A:[[900000,20]]});
 assert.deepEqual(JSON.parse(JSON.stringify(x)),[[0,300],[900000,780]]);
 const y=E.chargingSeries({generatorRun:[[0,1]],charger1W:[[0,100]],charger2W:[]});
 assert.equal(y[0][1],null);
 const z=E.chargingSeries({generatorRun:[[0,1]],charger1V:[[1,26]],charger1A:[[0,10]],charger2W:[[0,200]]});
 assert.equal(z[0][1],null);
});
test('total consumption includes inverter DC demand and losses without turning gaps or negative DC estimates into zero',()=>{
 assert.equal(E.totalConsumption(100,-200),300);
 assert.equal(E.totalConsumption(100,0),100);
 assert.equal(E.totalConsumption(100,50),100);
 assert.equal(E.totalConsumption(null,-200),null);
 assert.equal(E.totalConsumption(100,null),null);
 assert.equal(E.totalConsumption(-100,-200),null);
 const rows=E.consumptionSeries({loadW:[[0,100],[hour,200],[2*hour,300]],inverterW:[[0,-400],[2*hour,null]]});
 assert.deepEqual(JSON.parse(JSON.stringify(rows)),[[0,500],[hour,null],[2*hour,null]]);
 const r=analyse(buckets(1000),E.consumptionSeries({loadW:buckets(100),inverterW:buckets(-400)}));
 near(r.days[0].consumptionKWh,12);
});
test('Epoch comparison preserves signed net power and requires observed SOC near day edges',()=>{
 const r=analyse(buckets(1000),buckets(500),{batteryPower:buckets(-100),soc:[[start,.6],[start+day,.5]]});
 near(r.days[0].batteryNetKWh,-2.4);near(r.days[0].batteryCoverage,1);
 near(r.days[0].socStart,.6);near(r.days[0].socEnd,.5);
 assert.equal(r.days[1].socEnd,null);
});
test('AC charger energy is measured independently of unreliable generator flags',()=>{
 const x=E.chargingSeries({generatorRun:[[0,0]],charger1W:[[0,100]],charger2W:[[0,200]]});
 assert.deepEqual(JSON.parse(JSON.stringify(x)),[[0,300]]);
 const y=E.chargingSeries({charger1W:[[0,0]],charger2W:[[0,0]]});
 assert.deepEqual(JSON.parse(JSON.stringify(y)),[[0,0]]);
 const z=E.chargingSeries({generatorRun:[[0,1]],charger1W:[[0,null]],charger2W:[]});
 assert.equal(z[0][1],null);
});

test('the night projection reads the bank\'s own dusk-to-dawn drop, never an assumed capacity', () => {
  const dusk = start + 23 * hour, dawn = start + day + 7 * hour;
  // One full night: 0.90 at 23:00 falling to 0.80 by 07:00.
  const soc = [];
  for (let t = dusk; t <= dawn; t += hour / 12) soc.push([t, 0.90 - (t - dusk) / (8 * hour) * 0.10]);
  const drop = E.nightSocDrop({ soc }, dawn + hour);
  // A night still in progress is not counted.
  assert.equal(E.nightSocDrop({ soc }, dusk + 2 * hour), null);
  assert.ok(Math.abs(drop - 0.10) < 0.002, 'drop across the night is ' + drop);
  // A night whose record is missing one end produces nothing at all.
  assert.equal(E.nightSocDrop({ soc: soc.slice(0, 40) }, dawn + hour), null);
  assert.equal(E.nightSocDrop({}, dawn + hour), null);
});
