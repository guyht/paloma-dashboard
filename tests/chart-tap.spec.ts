import { test, expect } from '@playwright/test';
import { fixedTraffic, waitForChart } from './capture';
test('short tap shows chart details without a route, hold menu or camera change', async ({
  page,
  request,
}) => {
  await fixedTraffic(page, request, -80.8, [], true);
  await page.route('**/signalk/v2/api/resources/routes', (r) =>
    r.fulfill({ json: {} }),
  );
  await page.goto('/');
  await waitForChart(page);
  const canvas = page.locator('canvas.maplibregl-canvas');
  const chart = page.locator('.chart');
  await expect(page.locator('.signal.live')).toBeVisible();
  const box = (await canvas.boundingBox())!;
  const before = await chart.getAttribute('data-camera');
  if (test.info().project.use.hasTouch)
    await page.touchscreen.tap(box.x + 90, box.y + 140);
  else await canvas.click({ position: { x: 90, y: 140 } });
  const bar = page.getByRole('group', { name: 'Chart selection' });
  await expect(bar).toBeVisible();
  expect((await bar.boundingBox())!.height).toBeLessThan(
    page.viewportSize()!.height * 0.2,
  );
  await page.getByRole('button', { name: 'Show chart details' }).click();
  await expect(
    page.getByRole('region', { name: 'Chart details' }),
  ).toContainText('No charted depth');
  await page.getByRole('button', { name: 'Back to chart' }).click();
  await page.getByRole('button', { name: 'Dismiss chart selection' }).click();
  await expect(bar).toHaveCount(0);
  await expect(chart).toHaveAttribute('data-camera', before!);
  await canvas.click({ button: 'right', position: { x: 100, y: 140 } });
  await expect(
    page.getByRole('dialog', { name: 'Chart location' }),
  ).toBeVisible();
  await expect(bar).toHaveCount(0);
});
