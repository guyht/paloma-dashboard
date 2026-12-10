import { test, expect } from '@playwright/test';
import { relativeMotion, recent, targetsFrom } from '../src/traffic';
import { captureChart } from './capture';
test('relative motion, passing targets and stale reports', () => {
  const approach = relativeMotion([0, 0], [0.01, 0], 0, 0, 5, Math.PI * 1.5);
  expect(approach.seconds).toBeCloseTo(222.39, 1);
  expect(approach.cpa).toBeCloseTo(0, 3);
  expect(relativeMotion([0, 0], [0.01, 0], 0, 0, 5, Math.PI / 2).seconds).toBe(
    0,
  );
  expect(relativeMotion([0, 0], [0.01, 0], 2, 0, 2, 0).seconds).toBeUndefined();
  expect(recent(100, 200000)).toBe(false);
  expect(
    targetsFrom(
      {
        v: {
          'navigation.position': {
            value: { latitude: 0, longitude: 0 },
            time: 1,
          },
        },
      },
      2000000,
    ),
  ).toEqual([]);
});
test('inspect a crossing vessel on the live chart', async ({ page }, info) => {
  await page.goto('/');
  await page
    .getByRole('button', { name: 'Inspect Crossing simulator' })
    .click();
  const panel = page.getByRole('complementary', { name: 'AIS traffic' });
  await expect(panel.getByText('CPA', { exact: true })).toBeVisible();
  await expect(panel.locator('dd').first()).toContainText('nm');
  await captureChart(page, 'traffic-' + info.project.name);
  await panel.getByRole('button', { name: 'Instruments' }).click();
  await expect(
    page.getByRole('complementary', { name: 'Instruments' }),
  ).toBeVisible();
});
