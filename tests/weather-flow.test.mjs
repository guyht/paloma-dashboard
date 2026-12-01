import test from 'node:test'
import assert from 'node:assert/strict'
import { advanceParticle, advanceThroughField, flowBudget, traceTail } from '../src/weather-flow.ts'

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
  assert.deepEqual(flowBudget(390,850),{width:390,height:850,count:75})
  const phone=flowBudget(390,850,2)
  assert.ok(phone.width>=540 && phone.height>=1100 && phone.width*phone.height<=780_000)
  const large=flowBudget(3440,2160)
  assert.ok(large.width<=960 && large.height<=690 && large.count<=150)
  assert.equal(flowBudget(0,40),null)
})

test('streamlines curve through the sampled vector field with subpixel head motion',()=>{
  const swirl = (x,y) => [50-y, 50-x]
  const head = advanceThroughField(60,50,swirl,32,100,100)
  assert.ok(head && head[0]<60 && head[1]>50,'midpoint field bends a particle as it moves')
  const trail = traceTail(60,50,swirl,20,8)
  assert.equal(trail.length,9)
  assert.notEqual(trail[3][0],trail[0][0])
  assert.ok(trail.every(([x,y])=>Math.abs(Math.hypot(x-50,y-50)-10)<0.4))
})
test('integration and trail construction stop at the first masked sample',()=>{
  const masked = (x,y) => x>45 && x<47 ? null : [9,0]
  assert.equal(advanceThroughField(44,50,masked,50,100,100),null)
  const trail=traceTail(53,50,masked,24,8)
  assert.ok(trail.length>1 && trail.length<9)
  assert.ok(trail.every(([x])=>x>=47))
})
