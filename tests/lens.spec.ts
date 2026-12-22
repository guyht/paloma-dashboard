import { test, expect } from '@playwright/test';
import { waitForChart } from './capture';

test('a point watch drives the map clock and never opens History', async ({
  page,
}) => {
  await page.goto('/');
  await waitForChart(page);
  await page.getByRole('button', { name: 'Open Weather' }).click();
  await expect(page.locator('.stamp')).toContainText('kn');
  const details = page.getByRole('button', { name: 'Forecast details' });
  if (await details.isVisible()) await details.click();
  const watch = page.getByRole('slider', { name: 'Explore 24 hour forecast' });
  await expect(watch).toBeVisible();
  await expect(
    page.locator('.watch-plot path[data-series="wind"]'),
  ).toHaveAttribute('d', /L/);
  await watch.fill('24');
  await expect(watch).toHaveAttribute('min', '0');
  await watch.fill('6');
  await expect(page.getByLabel('Viewing time', { exact: true })).toHaveValue(
    '6',
  );
  await expect(
    page.locator('.watch-plot path[data-series="wind"]'),
  ).toHaveAttribute('d', /L/);
  await page.getByLabel('Viewing time', { exact: true }).fill('30');
  await expect(watch).toHaveValue('30');
  await expect(
    page.getByRole('heading', { name: 'Recorded tracks' }),
  ).toHaveCount(0);
});
test('compare departures to a picked point without changing a course', async ({
  page,
}) => {
  await page.goto('/');
  await waitForChart(page);
  await page.getByRole('button', { name: 'Open Weather' }).click();
  await expect(page.locator('.stamp')).toContainText('kn');
  const map = page.locator('.canvas').first();
  const b = (await map.boundingBox())!;
  await map.click({ position: { x: b.width * 0.55, y: b.height * 0.39 } });
  await expect(page.getByLabel('Move forecast point')).toBeVisible();
  const details = page.getByRole('button', { name: 'Forecast details' });
  if (await details.isVisible()) await details.click();
  await page.getByRole('button', { name: 'Compare departures' }).click();
  const panel = page.getByRole('region', { name: 'Departure comparison' });
  await expect(panel).toContainText('nm');
  await expect(
    panel.getByRole('button', { name: 'Select departure +6 h' }),
  ).toContainText(/\d+\.\d/);
  await panel.getByRole('button', { name: 'Select departure +6 h' }).click();
  await expect(page.getByLabel('Viewing time', { exact: true })).toHaveValue(
    '6',
  );
  await expect(panel).toContainText('Midpoint');
  // WebKit can size percentage grid minima against the whole card, not the cell.
  const alignment = await panel.evaluate((el: Element) => {
    const centres = (selector: string) => Array.from(el.querySelectorAll(selector), (cell) => {
      const box = cell.getBoundingClientRect();
      return box.left + box.width / 2;
    });
    const labels = centres('div.matrix > span');
    const readings = centres('button.matrix[aria-pressed="true"] > span');
    return { overflow: el.scrollWidth - el.clientWidth, labels, readings };
  });
  expect(alignment.overflow).toBe(0);
  expect(alignment.labels).toHaveLength(4);
  alignment.labels.forEach((x: number, i: number) =>
    expect(Math.abs(x - alignment.readings[i])).toBeLessThan(2),
  );
  await panel.getByRole('button', { name: 'Increase planning speed' }).click();
  await expect(panel).toContainText('6.5 kn');
  await expect(page.getByLabel('Move forecast point')).toBeVisible();
  await panel.getByRole('button', { name: 'Close comparison' }).click();
  await expect(panel).toHaveCount(0);
});
test('chart peek hides model trails without losing the chosen hour or map scale', async ({
  page,
}) => {
  await page.goto('/');
  await waitForChart(page);
  await page.getByRole('button', { name: 'Open Weather' }).click();
  const axis = page.getByLabel('Viewing time', { exact: true });
  await axis.fill('6');
  await expect(page.locator('canvas.wind-flow')).toBeVisible();
  const peek = page.getByRole('button', { name: 'Peek at chart' });
  await expect(peek).toBeVisible();
  const scale = async () =>
    (await page.locator('.canvas').first().getAttribute('data-view'))?.split(
      ',',
    )[2];
  const initial = await scale();
  await peek.click();
  await expect(page.locator('canvas.wind-flow')).toHaveCount(0);
  await expect(page.locator('.weather-legend')).toContainText(
    'Forecast hidden',
  );
  await page.getByRole('button', { name: 'Restore forecast' }).click();
  await expect(page.locator('canvas.wind-flow')).toBeVisible();
  await expect(axis).toHaveValue('6');
  expect(await scale()).toBe(initial);
});
