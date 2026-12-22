import { openForecastDetails } from './weather-panel';
import { expect } from '@playwright/test';
import { test } from './cache-browser';
test.use({ serviceWorkers: 'block' });

import { captureChart, showChartControls } from './capture';

test('reuse the visited forecast frame during a feed outage', async ({
  page,
}, info) => {
  await page.goto('/');
  async function openWeather() {
    await showChartControls(page);
    await page.getByRole('button', { name: 'Pages' }).click();
    await page.getByRole('button', { name: 'Weather', exact: true }).click();
    await openForecastDetails(page);
  }
  await openWeather();
  const panel = page.getByRole('complementary', { name: 'Weather forecast' });
  await expect(panel.getByLabel('Direction arrows')).toBeChecked();
  await page.route('**/weather/**', (r) => r.fulfill({ status: 503 }));
  await page.reload();
  await openWeather();
  await expect(panel).toContainText('Cached forecast');
  const legend = page.getByLabel('Weather field legend');
  await expect(legend).toContainText('Cached frame');
  await captureChart(page, 'cached-field-' + info.project.name);
  await expect(panel.getByLabel('Direction arrows')).toBeChecked();
  // The visible 24-hour outlook also visits the +12 h frame. Exercise a
  // frame beyond that plot so the outage tests an unvisited time.
  await panel.getByLabel('Viewing time').fill('36');
  await expect(panel).toContainText('Weather frame unavailable');
  await expect(panel.getByLabel('Direction arrows')).toHaveCount(0);
  await expect(panel.locator('.conditions > strong')).toHaveText('Unavailable');
  const retry = panel.getByRole('button', { name: 'Retry frame' });
  await expect(retry).toBeInViewport();
  await captureChart(page, 'frame-retry-' + info.project.name);
  await page.unroute('**/weather/**');
  await retry.click();
  await expect(panel.locator('.conditions > strong')).toHaveText(/^\d+\.\d kn$/);
  await expect(retry).toHaveCount(0);
  await expect(legend).toBeVisible();
  await expect(legend).not.toContainText('Cached frame');
  await expect(panel.getByLabel('Viewing time')).toHaveValue('36');
});

test('recover a first visit during a weather feed outage', async ({ page }, info) => {
  await page.route('**/weather/manifest.json', route => route.fulfill({ status: 503 }));
  await page.route('https://*.open-meteo.com/**',route=>route.abort());
  await page.goto('/');
  await showChartControls(page);
  await page.getByRole('button', { name: 'Pages' }).click();
  await page.getByRole('button', { name: 'Weather', exact: true }).click();
  const panel = page.getByRole('complementary', { name: 'Weather forecast' });
  const retry = panel.getByRole('button', { name: 'Retry weather feed' });
  await expect(retry).toBeEnabled();
  await panel.getByLabel('Viewing time').fill('6');
  await expect(panel.getByText('Weather feed unavailable')).toBeVisible();
  await retry.scrollIntoViewIfNeeded();
  await captureChart(page, 'feed-retry-' + info.project.name);
  await page.unroute('**/weather/manifest.json');
  await retry.click();
  await expect(panel.getByLabel('Direction arrows')).toBeChecked();
  await expect(panel.getByLabel('Viewing time')).toHaveValue('6');
  await expect(retry).toHaveCount(0);
});
