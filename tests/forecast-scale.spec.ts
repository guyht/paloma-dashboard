import { expect, test } from '@playwright/test';
import { captureChart, showChartControls } from './capture';

test('keep the point forecast while hiding coarse weather shading at local chart scales', async ({ page }, info) => {
  test.slow();
  await page.goto('/');
  await showChartControls(page);
  await page.getByRole('button', { name: 'Pages', exact: true }).click();
  await page.getByRole('button', { name: 'Weather', exact: true }).click();
  const chart = page.getByRole('region', { name: 'Vessel position map' });
  const legend = chart.locator('.weather-legend');
  const area = legend.getByText(/Area forecast/);
  await expect(legend.locator('.legend-ramp')).toBeVisible();
  const zoomIn = chart.getByRole('button', { name: 'Zoom in', exact: true });
  const zoomOut = chart.getByRole('button', { name: 'Zoom out', exact: true });
  const scale = chart.locator('.maplibregl-ctrl-scale');
  for (let step = 0; step < 5; step++) {
    const previous = await scale.innerText();
    await zoomIn.click();
    await expect(scale).not.toHaveText(previous);
  }
  await expect(area).toBeVisible();
  await expect(legend.locator('.legend-ramp')).toHaveCount(0);
  await expect(chart.locator('canvas.wind-flow')).toBeVisible();
  const panel = page.getByRole('complementary', { name: 'Weather forecast' });
  await expect(panel.locator('.stamp [role=status] b')).toHaveText(/^[\d.]+ kn$/);
  await captureChart(page, 'weather-area-forecast-' + info.project.name);
  for (let step = 0; step < 5; step++) {
    const previous = await scale.innerText();
    await zoomOut.click();
    await expect(scale).not.toHaveText(previous);
  }
  await expect(area).toHaveCount(0);
  await expect(legend.locator('.legend-ramp')).toBeVisible();
});
