import { test, expect, type Page } from '@playwright/test';
import { captureChart, showChartControls, waitForChart } from './capture';
import { openForecastDetails } from './weather-panel';
async function openWeather(page: Page) {
  await page.goto('/');
  await showChartControls(page);
  await page.getByRole('button', { name: 'Open Weather', exact: true }).click();
}

test('load dated satellite tiles with precipitation and clear them when forecasting', async ({
  page,
}, info) => {
  await openWeather(page);
  const chart = page.locator('.chart');
  await waitForChart(page);
  await openForecastDetails(page);
  await page.getByRole('button', { name: 'Choose weather layer' }).click();
  await page.getByRole('dialog', { name: 'Weather layers' })
    .getByRole('button', { name: 'Rain', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Choose weather layer' })).toContainText('Rain');
  await openForecastDetails(page);
  await page.getByLabel('Satellite imagery').check();
  await expect(chart).toHaveAttribute('data-satellite-loaded', 'true');
  await expect(page.getByText('Simulated cloud imagery')).toBeVisible();
  await page.getByText('Simulated cloud imagery').scrollIntoViewIfNeeded();
  await page.getByLabel('Imagery opacity').fill('0.95');
  await expect(chart).toHaveAttribute('data-satellite-loaded', 'true');
  await captureChart(page, 'satellite-' + info.project.name);
  await page.getByRole('button',{name:'Forecast details'}).click();
  await page.getByLabel('Viewing time').fill('6');
  await openForecastDetails(page);
  await expect(
    page.getByText('Satellite observations are available at Now'),
  ).toBeVisible();
  await expect(chart).toHaveAttribute('data-satellite-loaded', 'false');
  await page.getByRole('button',{name:'Forecast details'}).click();
  await page.getByRole('button', { name: 'Back to now' }).click();
  await openForecastDetails(page);
  await expect(chart).toHaveAttribute('data-satellite-loaded', 'true');
  await page.getByLabel('Satellite imagery').uncheck();
  await expect(chart).toHaveAttribute('data-satellite-loaded', 'false');
});

test('distinguish stale satellite scans from tile outages', async ({
  page,
}) => {
  let old = true;
  await page.route('**/weather/manifest.json', (route) =>
    route.fulfill({
      json: {
        v: 1,
        source: 'Bench satellite',
        layers: {
          satellite: {
            bounds: [-81, 8.8, -79, 10.2],
            maxAgeMinutes: 30,
            frames: [
              {
                valid: new Date(
                  Date.now() - (old ? 3600000 : 1000),
                ).toISOString(),
                url: 'tiles/{z}/{x}/{y}.png',
              },
            ],
          },
        },
      },
    }),
  );
  await page.route('**/weather/tiles/**', (route) =>
    route.fulfill({ status: 503, body: 'Unavailable' }),
  );
  await openWeather(page);
  await openForecastDetails(page);
  await page.getByLabel('Satellite imagery').check();
  await expect(page.getByText('No recent satellite imagery')).toBeVisible();
  old = false;
  await openWeather(page);
  await openForecastDetails(page);
  await page.getByLabel('Satellite imagery').check();
  await expect(
    page.getByRole('alert').filter({ hasText: 'Satellite tile unavailable' }),
  ).toBeVisible();
  await page.getByLabel('Satellite imagery').uncheck();
  await expect(page.getByText('Satellite tile unavailable')).toHaveCount(0);
});
