import { expect, test } from '@playwright/test';
import { captureChart, waitForChart } from './capture';
import { fieldColor } from '../src/weather';

test('clamp the wind colour scale at both ends', () => {
  expect(fieldColor('wind', -5)).toBe(fieldColor('wind', 0));
  expect(fieldColor('wind', 60)).toBe(fieldColor('wind', 45));
  expect(fieldColor('wind', 20)).not.toBe(fieldColor('wind', 6));
});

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
    await waitForChart(page);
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
  await expect.poll(pixels, { timeout: 15000 }).toBeGreaterThan(0);
  const first = await pixels();
  await expect.poll(pixels).not.toBe(first);
  await expect
    .poll(() =>
      trails.evaluate((canvas: HTMLCanvasElement) => {
        const data = canvas
          .getContext('2d')!
          .getImageData(0, 0, canvas.width, canvas.height).data;
        let light = 0,
          dark = 0;
        for (let i = 0; i < data.length; i += 4) {
          if (data[i + 3] < 140) continue;
          if (data[i] > 225) light++;
          if (data[i] < 40) dark++;
          if (light > 10 && dark > 10) return true;
        }
        return false;
      }),
    )
    .toBe(true);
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
