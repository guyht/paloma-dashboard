import { expect, test } from '@playwright/test';
import { captureChart, waitForChart } from './capture';

test('save an offline field, preserve it after a failed replacement and play unvisited frames offline', async ({ page }, info) => {
  const start = Date.now();
  let failReplacement = false;
  let offlineFetches = 0;
  await page.clock.setFixedTime(start);
  await page.route('**/weather/manifest.json', async route => {
    const manifest = await (await route.fetch()).json();
    manifest.layers.wind.run = new Date(start).toISOString();
    manifest.layers.wind.frames = [0, 3, 6].map(hour => ({
      valid: new Date(start + hour * 3600000).toISOString(),
      url: 'offline-pack-' + hour + '.json',
    }));
    await route.fulfill({ json: manifest });
  });
  await page.route('**/weather/offline-pack-*.json', route => {
    const hour = Number(new URL(route.request().url()).pathname.match(/offline-pack-(\d+)/)![1]);
    return failReplacement && hour === 6
      ? route.fulfill({ status: 404 })
      : route.fulfill({ json: { values: Array(320).fill(13 + hour * 2) } });
  });
  async function openWeather() {
    await page.getByRole('button', { name: 'Pages', exact: true }).click();
    await page.getByRole('button', { name: 'Weather', exact: true }).click();
    await waitForChart(page);
    await page.getByText('Offline weather', { exact: true }).click();
  }
  const panel = page.getByRole('complementary', { name: 'Weather forecast' });
  const pack = panel.locator('.forecast-pack');
  await page.goto('/');
  await openWeather();
  await pack.getByRole('button', { name: 'Save field for offline use' }).click();
  await expect(pack.getByText('Weather pack saved', { exact: true })).toBeVisible();
  await expect(pack.getByText(/3 frames/)).toBeVisible();
  failReplacement = true;
  await pack.getByRole('button', { name: 'Replace saved pack' }).click();
  await expect(pack.getByText('Forecast request failed', { exact: true })).toBeVisible();
  await expect(pack.getByText(/3 frames/)).toBeVisible();

  await page.evaluate(() => caches.delete('paloma-forecast-v1'));
  await page.route('**/weather/**', route => {
    if (route.request().url().includes('offline-pack')) offlineFetches++;
    return route.abort();
  });
  await page.reload();
  await openWeather();
  await pack.getByRole('button', { name: 'Use saved forecast' }).click();
  await expect(panel.getByText(/Saved forecast · Simulated coastal forecast/)).toBeVisible();
  await panel.getByLabel('Viewing time').fill('6');
  await page.locator('.canvas').click({ position: { x: 170, y: 180 } });
  await expect(panel.locator('strong')).toHaveText('25.0 kn');
  await pack.locator('summary').scrollIntoViewIfNeeded();
  await captureChart(page, 'offline-weather-pack-' + info.project.name);
  expect(offlineFetches).toBe(0);
  await pack.getByRole('button', { name: 'Remove saved pack' }).click();
  await expect(pack.getByText('Weather pack removed', { exact: true })).toBeVisible();
  await expect(panel.getByText(/Saved forecast ·/)).toHaveCount(0);
});
