import { test, expect } from '@playwright/test';
import { captureChart, showChartControls, waitForChart } from './capture';

test('keep a plotted route visible through touch-device rotation', async ({
  page,
}, info) => {
  test.skip(!info.project.use.hasTouch, 'Requires a touchscreen profile');
  await page.goto('/');
  await showChartControls(page);
  await page.getByRole('button', { name: 'Open Routes', exact: true }).tap();
  await waitForChart(page);
  const name = page.getByLabel('Route name', { exact: true });
  await name.fill('Coastal approach');
  const canvas = page.locator('.canvas');
  const initial = (await canvas.boundingBox())!;
  for (const x of [0.25, 0.65]) {
    await canvas.tap({
      position: { x: initial.width * x, y: initial.height * 0.45 },
    });
  }
  const selected = page.getByRole('button', { name: /WP 2/ });
  await expect(selected).toHaveAttribute('aria-pressed', 'true');
  const viewport = page.viewportSize()!;
  await page.setViewportSize({
    width: viewport.height,
    height: viewport.width,
  });
  await expect(name).toHaveValue('Coastal approach');
  await expect(page.locator('.chart')).toHaveAttribute(
    'data-visible-route-points',
    '2',
  );
  await expect
    .poll(async () => Math.round((await canvas.boundingBox())!.width))
    .not.toBe(Math.round(initial.width));
  await page.getByRole('button', { name: /WP 1/ }).tap();
  await expect(selected).toHaveAttribute('aria-pressed', 'false');
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await captureChart(page, 'rotated-' + info.project.name);
  await page.setViewportSize(viewport);
  await expect(name).toHaveValue('Coastal approach');
  await expect(page.getByRole('button', { name: /WP 1/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
});
