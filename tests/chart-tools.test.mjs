import assert from 'node:assert/strict';
import test from 'node:test';
import { createRuler, segmentHit } from '../public/chart-tools.js';

test('ruler does not reset on a third tap; endpoint replacement and reset are explicit', () => {
  const ruler = createRuler();
  const a = {lat: 10, lon: -80}, b = {lat: 10, lon: -79}, c = {lat: 11, lon: -78};
  assert.ok(ruler.place(a));
  assert.ok(ruler.place(b));
  assert.equal(ruler.place(c), false);
  assert.deepEqual(ruler.a, a);
  assert.deepEqual(ruler.b, b);
  ruler.replace = 'a';
  assert.equal(ruler.place({lat: 91, lon: 0}), false);
  assert.equal(ruler.replace, 'a');
  assert.ok(ruler.place(c));
  assert.deepEqual(ruler.a, c);
  assert.deepEqual(ruler.b, b);
  ruler.clear();
  assert.equal(ruler.a, null);
  assert.equal(ruler.b, null);
  assert.equal(ruler.replace, null);
});
test('route hits project to the finite segment, including degenerate legs', () => {
  const a = {x:0,y:0}, b = {x:20,y:0};
  assert.deepEqual(segmentHit({x:10,y:2}, a, b), {x:10,y:0,distance:2});
  assert.deepEqual(segmentHit({x:25,y:0}, a, b), {x:20,y:0,distance:5});
  assert.deepEqual(segmentHit({x:0,y:2}, a, a), {x:0,y:0,distance:2});
});
