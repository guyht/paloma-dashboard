import test from 'node:test'
import assert from 'node:assert/strict'
import { advanceParticle, flowBudget } from '../src/weather-flow.ts'

test('wind and current particles advance toward east/north with bounded speed',()=>{
  const east = advanceParticle(10,12,[6,0],40,100,100)
  const north = advanceParticle(10,12,[0,6],40,100,100)
  assert.ok(east[0]>10 && east[1]===12)
  assert.ok(north[0]===10 && north[1]<12)
  assert.deepEqual(advanceParticle(20,20,[150,0],50,100,100),[24,20])
  assert.equal(advanceParticle(10,12,[0,0],40,100,100),null)
  assert.equal(advanceParticle(1,12,[-5,0],100,100,100),null)
})
test('flow texture and particle population are bounded on phones and large screens',()=>{
  assert.deepEqual(flowBudget(390,850),{width:229,height:500,count:75})
  const large=flowBudget(3440,2160)
  assert.ok(large.width<=960 && large.height<=500 && large.count<=150)
  assert.equal(flowBudget(0,40),null)
})
