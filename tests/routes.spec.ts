import { test, expect } from '@playwright/test';
import { captureChart } from './capture';
test('plot, edit and reload a route and waypoint via Signal K', async ({
  page,
  request,
}, info) => {
  await page.goto('/');
  await expect(page.locator('.chart')).toHaveAttribute('data-ready', 'true');
  await page.getByRole('button', { name: 'Plan', exact: true }).click();
  const name = 'Passage ' + info.project.name;
  await page.getByLabel('Route name', { exact: true }).fill(name);
  const chart = page.locator('.canvas');
  const box = await chart.boundingBox();
  async function plot(x: number, y: number) {
    await chart.click({ position: { x: box!.width * x, y: box!.height * y } });
  }
  await plot(0.3, 0.4);
  await plot(0.55, 0.3);
  await plot(0.68, 0.28);
  await page.getByRole('button', { name: 'Move', exact: true }).click();
  await plot(0.6, 0.38);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await page.getByRole('button', { name: /WP 2/ }).click();
  await page.getByLabel('Waypoint name').fill('Approach ' + info.project.name);
  await page
    .getByRole('button', { name: 'Save waypoint', exact: true })
    .click();
  await expect(page.getByText('Waypoint saved', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Save route', exact: true }).click();
  await expect(page.getByText('Route saved', { exact: true })).toBeVisible();
  const catalog = await (
    await request.get('/signalk/v2/api/resources/routes')
  ).json();
  const id = Object.keys(catalog).find((key) => catalog[key].name === name)!;
  expect(catalog[id].feature.geometry.coordinates).toHaveLength(3);
  await page.reload();
  await page.getByRole('button', { name: 'Plan', exact: true }).click();
  await page.getByLabel('Saved routes').selectOption(id);
  await expect(page.getByRole('button', { name: /WP 3/ })).toBeVisible();
  await expect(page.locator('.chart')).toHaveAttribute(
    'data-visible-route-points',
    '3',
  );
  await captureChart(page, 'plan-' + info.project.name);
});
