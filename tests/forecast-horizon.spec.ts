import { expect, test } from '@playwright/test';
import { captureChart, waitForChart } from './capture';

test('extend the wind timeline only when the feed supplies later frames', async ({ page }, info) => {
  const now = Date.now();
  await page.clock.setFixedTime(now);
  const grid = { bounds: [-81, 8, -78, 11], width: 2, height: 2, run: new Date(now).toISOString() };
  const makeFrames = (hours: number[], field: string) => hours.map(hour => ({
    valid: new Date(now + hour * 3600000).toISOString(),
    url: field + '-' + hour + '.json',
  }));
  await page.route('**/weather/manifest.json', route => route.fulfill({ json: {
    v: 1,
    source: 'Extended Wind Test',
    layers: {
      wind: { ...grid, frames: makeFrames(Array.from({ length: 29 }, (_, i) => 6 * i), 'wind') },
      wave: { ...grid, frames: makeFrames([0, 24, 48], 'wave') },
    },
  } }));
  await page.route('**/weather/wind-*.json', route =>
    route.fulfill({ json: { values: Array(4).fill(8), north: Array(4).fill(3) } }),
  );
  await page.route('**/weather/wave-*.json', route =>
    route.fulfill({ json: { values: Array(4).fill(1.5) } }),
  );

  await page.goto('/');
  await waitForChart(page);
  await page.getByRole('button', { name: 'Pages', exact: true }).click();
  await page.getByRole('button', { name: 'Weather', exact: true }).click();
  const timeline = page.getByRole('slider', { name: 'Viewing time' });
  const extend = page.getByRole('button', { name: 'Extended forecast' });
  await expect(timeline).toHaveAttribute('max', '48');
  await extend.click();
  await expect(timeline).toHaveAttribute('max', '168');
  const lastFrame = page.waitForResponse('**/weather/wind-168.json');
  await timeline.fill('168');
  expect((await lastFrame).ok()).toBe(true);
  await expect(timeline).toHaveAttribute('aria-valuetext', /168 hours ahead/);
  await expect(page.getByLabel('Weather field legend')).toBeVisible();
  await captureChart(page, 'extended-wind-forecast-' + info.project.name);
  await timeline.fill('-3');
  await expect(page.getByRole('heading', { name: 'Recorded tracks' })).toBeVisible();
  await timeline.fill('168');
  await expect(page.getByLabel('Weather field legend')).toBeVisible();
  await expect(timeline).toHaveValue('168');
  await page.getByRole('combobox', { name: /^Weather field/ }).selectOption('wave');
  await expect(extend).toHaveCount(0);
  await expect(timeline).toHaveAttribute('max', '48');
  await expect(timeline).toHaveValue('48');
});
