import test from 'node:test';
import assert from 'node:assert/strict';
import { depthHistory, depthRange, formatSubDepth } from '../src/depth.ts';

test('depth history preserves empty hours and genuine zero means', () => {
  const history = depthHistory({
    10: { ds: 50, dn: 1 }, // outside the 24-hour window
    12: { ds: 0, dn: 1 },
    13: { ds: 4, dn: 0 },
    35: { ds: 27, dn: 3 }
  }, 35 * 3_600_000 + 42);
  assert.equal(history.length, 24);
  assert.deepEqual(history[0], { hour: 12, mean: 0 });
  assert.deepEqual(history[1], { hour: 13, mean: null });
  assert.deepEqual(history.at(-1), { hour: 35, mean: 9 });
  assert.deepEqual(depthRange(history), { bottom: -3, top: 9 });
  assert.equal(depthRange(depthHistory({}, 0)), null);
});

test('depth sub-readings preserve the narrow-card precision and missing geometry', () => {
  assert.deepEqual([null, -0.9, 0, 0.7, 99.9, 100].map(formatSubDepth), ['—', '-1', '0', '0.7', '99.9', '100']);
  assert.deepEqual(depthRange([{ hour: 1, mean: 4 }]), { bottom: 3, top: 5 });
});
