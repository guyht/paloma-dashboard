import { expect, test } from '@playwright/test';
import { captureChart, showChartControls, waitForChart } from './capture';

test('rotate the chart and restore north-up with the compass', async ({
  page,
}, info) => {
  await page.goto('/');
  await showChartControls(page);
  const compass = page.getByRole('button', { name: /reset north/i });
  const needle = compass.locator('.maplibregl-ctrl-icon');
  const angle = () =>
    needle.evaluate((el) => Number.parseFloat(el.style.transform.slice(7)));
  await expect(compass).toBeVisible();
  await expect.poll(angle).toBe(0);
  const canvas = page.locator('canvas.maplibregl-canvas');
  await canvas.press('Shift+ArrowRight');
  await expect.poll(angle).toBeLessThan(-5);
  await captureChart(page, 'compass-' + info.project.name);
  if (info.project.use.hasTouch) await compass.tap();
  else await compass.click();
  await expect.poll(angle).toBe(0);
  const source = page.getByRole('button', { name: 'Chart sources' });
  await source.click();
  const [caption, button] = await Promise.all([
    page.locator('.map-caption').boundingBox(),
    compass.boundingBox(),
  ]);
  expect(caption!.x + caption!.width).toBeLessThan(button!.x);
});

test('fit a draft route after zooming away from its endpoints', async ({
  page,
}, info) => {
  await page.goto('/');
  await showChartControls(page);
  await page.getByRole('button', { name: 'Open Routes', exact: true }).click();
  const chart = page.locator('.chart');
  await waitForChart(page);
  const fit = page.getByRole('button', { name: 'Fit route', exact: true });
  await expect(fit).toBeDisabled();
  const canvas = page.locator('canvas.maplibregl-canvas');
  const bounds = (await page.locator('.chart .canvas').boundingBox())!;
  for (const x of [0.18, 0.74]) {
    await canvas.click({
      position: { x: x * bounds.width, y: (0.7 - x * 0.5) * bounds.height },
    });
  }
  await expect(chart).toHaveAttribute('data-visible-route-points', '2');
  const zoom = page.getByRole('button', { name: 'Zoom in', exact: true });
  // Wait for each MapLibre moveend; another click during a transition
  // interrupts that step instead of accumulating three zoom levels.
  const level = async () => Number((await page.locator('.canvas').getAttribute('data-view'))?.split(',')[2]);
  const start = await level();
  for (let i = 1; i <= 3; i++) {
    await zoom.click();
    await expect.poll(level).toBeCloseTo(start + i, 2);
  }
  await expect(chart).toHaveAttribute('data-visible-route-points', '0');
  if (info.project.use.hasTouch) await fit.tap();
  else await fit.click();
  await expect(chart).toHaveAttribute('data-visible-route-points', '2');
  await expect(page.getByRole('button', { name: /WP 2/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await captureChart(page, 'fit-route-' + info.project.name);
});
