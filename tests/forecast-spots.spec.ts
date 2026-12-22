import { openForecastDetails } from './weather-panel';
import { expect, test } from '@playwright/test';
import { readForecastSpots } from '../src/forecast-spots';
import { captureChart, showChartControls, waitForChart } from './capture';
test.use({ serviceWorkers: 'block' });

test('validate stored spot names and coordinates and keep one entry per point', () => {
  expect(readForecastSpots('{bad')).toEqual([]);
  expect(readForecastSpots(JSON.stringify([
    { name: ' Harbour ', point: [-79.95, 9.38] },
    { name: 'Duplicate', point: [-79.95, 9.38] },
    { name: 'Invalid', point: [0, 92] },
    { name: '', point: [0, 0] },
  ]))).toEqual([{ name: 'Harbour', point: [-79.95, 9.38] }]);
});

test('save and reopen a chart spot with its wind outlook after a reload', async ({ page }, info) => {
  const start = Date.now();
  await page.clock.setFixedTime(new Date(start));
  await page.route('**/weather/manifest.json', async route => {
    const manifest = await (await route.fetch()).json();
    manifest.layers.wind.run = new Date(start).toISOString();
    manifest.layers.wind.frames = [0, 3, 6, 24, 27].map(hour => ({
      valid: new Date(start + hour * 3600000).toISOString(), url: 'spot-' + hour + '.json',
    }));
    await route.fulfill({ json: manifest });
  });
  await page.route('**/weather/spot-*.json', route => {
    const hour = Number(new URL(route.request().url()).pathname.match(/spot-(\d+)/)![1]);
    return hour === 6 ? route.fulfill({ status: 404 }) : route.fulfill({ json: { values: Array(320).fill(10 + hour) } });
  });
  async function openWeather() {
    await showChartControls(page);
    await page.getByRole('button', { name: 'Pages', exact: true }).click();
    await page.getByRole('button', { name: 'Weather', exact: true }).click();
    await openForecastDetails(page);
    await waitForChart(page);
  }
  const panel = page.getByRole('complementary', { name: 'Weather forecast' });
  const spots = panel.locator('.forecast-spots');
  const pin = page.getByRole('img', { name: 'Picked weather point' });
  await page.goto('/');
  await openWeather();
  await page.locator('.canvas').click({ position: { x: 170, y: 180 } });
  await expect(pin).toBeVisible();
  await spots.locator('summary').click();
  await spots.getByRole('button', { name: 'Save picked point' }).click();
  await spots.getByRole('textbox', { name: 'Spot name' }).fill('Outer harbour');
  await spots.getByRole('button', { name: 'Save spot', exact: true }).click();
  await expect(spots.getByText('Wind 10.0–34.0 kn · 3 frames')).toBeVisible();
  await captureChart(page, 'saved-forecast-spot-' + info.project.name);
  await page.reload();
  await openWeather();
  await spots.locator('summary').click();
  const harbour = spots.getByRole('button', { name: /Outer harbour/ }).first();
  await harbour.click();
  await expect(harbour).toHaveAttribute('aria-pressed', 'true');
  await expect(pin).toBeVisible();
  await spots.getByRole('button', { name: 'Remove Outer harbour' }).click();
  await expect(harbour).toHaveCount(0);
});
