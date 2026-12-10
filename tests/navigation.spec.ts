import { expect, test } from '@playwright/test';
import { projectCourse } from '../src/navigation';

test('six-minute course predictor respects units and crosses the date line', () => {
  const end = projectCourse([179.999, 0], 1852 / 3600, Math.PI / 2, 360)!;
  expect(end[0]).toBeCloseTo(180.000666, 5);
  expect(end[1]).toBeCloseTo(0, 8);
  expect(projectCourse([0, 0], undefined, 0, 360)).toBeUndefined();
  expect(projectCourse([0, 0], 1, undefined, 360)).toBeUndefined();
});
