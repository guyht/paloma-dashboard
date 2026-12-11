import { expect, test } from '@playwright/test';
import { appendWatchFix, observedDrift, type WatchFix } from '../src/anchor-motion';
import { projectDistance } from '../src/navigation';

test('estimate ten-minute ground movement across the date line and reject stale or interrupted fixes', () => {
  const start: WatchFix = { time: 1000, position: [179.995, 0] };
  const window = 600000;
  let fixes = [start];
  for (let elapsed = 5000; elapsed <= window; elapsed += 5000) {
    const position = projectDistance(start.position, Math.PI / 2, 1852 * elapsed / window);
    fixes = appendWatchFix(fixes, { time: start.time + elapsed, position });
  }

  const last = fixes.at(-1)!;
  expect(observedDrift(fixes.slice(0, -1), last.time)).toBeUndefined();
  expect(observedDrift(fixes, last.time)).toBeCloseTo(6, 6);
  expect(observedDrift(fixes, last.time + 10000)).toBeUndefined();
  expect(appendWatchFix(fixes, start)).toBe(fixes);

  const afterGap = { ...last, time: last.time + 15000 };
  expect(observedDrift(appendWatchFix(fixes, afterGap), afterGap.time)).toBeUndefined();

  const stationary = fixes.map(fix => ({ ...fix, position: start.position }));
  expect(observedDrift(stationary, last.time)).toBe(0);
});
