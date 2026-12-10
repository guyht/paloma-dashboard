import { expect, test } from '@playwright/test';
import { captureChart } from './capture';

test('animate the selected wind field and stop for reduced motion, stale data or another field', async ({
  page,
}, info) => {
  let stale = false;
  await page.route('**/weather/manifest.json', async (route) => {
    const manifest = await (await route.fetch()).json();
    manifest.layers.wind.run = new Date(
      Date.now() - (stale ? 7200000 : 0),
    ).toISOString();
    manifest.layers.wind.maxAgeMinutes = 60;
    await route.fulfill({ json: manifest });
  });
  async function openWeather() {
    await page.goto('/');
    await page.getByRole('button', { name: 'Pages', exact: true }).click();
    await page.getByRole('button', { name: 'Weather', exact: true }).click();
  }
  await openWeather();
  const enabled = page.getByLabel('Animated wind trails');
  const trails = page.locator('canvas.wind-flow');
  await expect(enabled).toBeChecked();
  await expect(trails).toBeVisible();
  const pixels = () =>
    trails.evaluate((canvas: HTMLCanvasElement) => {
      const data = canvas
        .getContext('2d')!
        .getImageData(0, 0, canvas.width, canvas.height).data;
      let sum = 0;
      for (let i = 3; i < data.length; i += 16) sum += data[i];
      return sum;
    });
  await expect.poll(pixels).toBeGreaterThan(0);
  const first = await pixels();
  await expect.poll(pixels).not.toBe(first);
  await captureChart(page, 'wind-trails-' + info.project.name);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(trails).toBeHidden();
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await expect(trails).toBeVisible();
  await enabled.uncheck();
  await expect(trails).toHaveCount(0);
  await enabled.check();
  await page
    .getByRole('combobox', { name: 'Weather field', exact: true })
    .selectOption('swell');
  await expect(trails).toHaveCount(0);
  stale = true;
  await openWeather();
  await expect(enabled).toBeDisabled();
  await expect(trails).toHaveCount(0);
});
