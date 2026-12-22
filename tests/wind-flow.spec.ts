import { expect, test } from '@playwright/test';
import { captureChart, showChartControls } from './capture';
import { fieldColor } from '../src/weather';
import { openForecastDetails } from './weather-panel';

test('clamp the wind colour scale at both ends', () => {
  expect(fieldColor('wind', -5)).toBe(fieldColor('wind', 0));
  expect(fieldColor('wind', 60)).toBe(fieldColor('wind', 45));
  expect(fieldColor('wind', 20)).not.toBe(fieldColor('wind', 6));
});

test.use({ serviceWorkers: 'block' });
test('animate the selected wind field and stop for reduced motion, stale data or another field', async ({
  page, request,
}, info) => {
  let stale = false;
  const publication = await (await request.get('/weather/manifest.json')).json();
  const issuance = Date.now();
  await page.route('**/weather/manifest.json', async (route) => {
    const manifest = structuredClone(publication);
    manifest.layers.wind.run = new Date(
      issuance - (stale ? 7200000 : 0),
    ).toISOString();
    manifest.layers.wind.maxAgeMinutes = 60;
    await route.fulfill({ json: manifest });
  });
  async function openWeather() {
    await page.goto('/');
    await showChartControls(page);
    await page.getByRole('button', { name: 'Pages', exact: true }).click();
    await page.getByRole('button', { name: 'Weather', exact: true }).click();
    await openForecastDetails(page);
  }
  await openWeather();
  const enabled = page.getByLabel('Animated wind trails');
  const trails = page.locator('canvas.wind-flow');
  const details = page.getByRole('button', { name: 'Forecast details' });
  await expect(enabled).toBeChecked();
  await details.click();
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
  await details.click();
  await enabled.uncheck();
  await details.click();
  await expect(trails).toHaveCount(0);
  await details.click();
  await enabled.check();
  await page.getByRole('button', { name: 'Choose weather layer' }).click();
  await page.getByRole('dialog', { name: 'Weather layers' })
    .getByRole('button', { name: 'Swell', exact: true }).click();
  await expect(page.getByRole('combobox', { name: 'Weather field', exact: true })).toHaveValue('swell');
  await expect(trails).toHaveCount(0);
  await expect(page.locator('canvas.swell-flow')).toBeVisible();
  stale = true;
  await openWeather();
  await expect(enabled).toBeDisabled();
  await expect(trails).toHaveCount(0);
});
