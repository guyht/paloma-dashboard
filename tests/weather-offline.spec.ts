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
    await page.getByRole('button', { name: 'Open Weather', exact: true }).click();
    await openForecastDetails(page);
  }
  await openWeather();
  const panel = page.getByRole('complementary', { name: 'Weather forecast' });
  await expect(panel.getByLabel('Direction arrows')).toBeChecked();
  // The first paint can precede the asynchronous cache writes. Simulate
  // losing connectivity only once the manifest and wind samples are on disk.
  await expect.poll(() => page.evaluate(async () => {
    const cache = await caches.open('paloma-forecast-v1');
    const keys = await cache.keys();
    return keys.some(k => k.url.endsWith('/weather/manifest.json')) &&
      keys.some(k => k.url.includes('/wind/') && k.url.includes('_paloma_frame'));
  })).toBe(true);
  await page.route('https://*.open-meteo.com/**', r => r.abort());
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
  const details = page.getByRole('button', {name:'Forecast details', exact:true});
  await details.click();
  await panel.getByLabel('Viewing time').fill('36');
  await openForecastDetails(page);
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
  await details.click();
  await expect(legend).toBeVisible();
  await expect(legend).not.toContainText('Cached frame');
  await expect(panel.getByLabel('Viewing time')).toHaveValue('36');
});

test('recover a first visit during a weather feed outage', async ({ page }, info) => {
  await page.route('**/weather/manifest.json', route => route.fulfill({ status: 503 }));
  await page.route('https://*.open-meteo.com/**',route=>route.abort());
  await page.goto('/');
  await showChartControls(page);
  await page.getByRole('button', { name: 'Open Weather', exact: true }).click();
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
