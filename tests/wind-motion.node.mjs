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
