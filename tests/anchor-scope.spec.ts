import { expect, test } from '@playwright/test';
import { anchorScope } from '../src/anchor-scope';

test('calculate scope and a radius estimate only from valid entered measurements', () => {
  expect(anchorScope(undefined, 6)).toBeUndefined();
  expect(anchorScope(30, 0)).toBeUndefined();
  expect(anchorScope(5, 6)).toBeUndefined();
  expect(anchorScope(6, 6, 2)).toEqual({ scope: 1, reach: 0, radius: 2 });
  expect(anchorScope(30, 6, -1)?.radius).toBeUndefined();
  const result = anchorScope(30, 6, 3)!;
  expect(result.scope).toBe(5);
  expect(result.reach).toBeCloseTo(29.39, 2);
  expect(result.radius).toBe(36);
});
