import { expect, test } from '@playwright/test';
import { captureChart, captureScreen, showChartControls } from './capture';
test.use({ serviceWorkers: 'block' });

test('keep one clock across forecast layers and offer a jump for shorter coverage', async ({ page }, info) => {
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
      precip: { ...grid, frames: makeFrames([0, 168], 'rain') },
    },
  } }));
  await page.route('**/weather/wind-*.json', route =>
    route.fulfill({ json: { values: Array(4).fill(8), north: Array(4).fill(3) } }),
  );
  await page.route('**/weather/rain-*.json', route =>
    route.fulfill({ json: { values: Array(4).fill(0.2) } }),
  );
  await page.route('**/weather/wave-*.json', route =>
    route.fulfill({ json: { values: Array(4).fill(1.5) } }),
  );

  await page.goto('/');
  await showChartControls(page);
  await page.getByRole('button', { name: 'Pages', exact: true }).click();
  await page.getByRole('button', { name: 'Weather', exact: true }).click();
  const timeline = page.getByRole('slider', { name: 'Viewing time' });
  const extend = page.getByRole('button', { name: 'Extended forecast' });
  await expect(extend).toHaveCount(0);
  await expect(timeline).toHaveAttribute('max', '168');
  const lastFrame = page.waitForResponse('**/weather/wind-168.json');
  await timeline.fill('168');
  expect((await lastFrame).ok()).toBe(true);
  await expect(timeline).toHaveAttribute('aria-valuetext', /168 hours ahead/);
  await expect(page.getByLabel('Weather field legend')).toBeVisible();
  await captureChart(page, 'extended-wind-forecast-' + info.project.name);
  await timeline.fill('-3');
  await expect(page.getByRole('heading', { name: 'Recorded tracks' })).toHaveCount(0);
  await expect(page.locator('.stamp')).toContainText('No forecast for this time');
  await timeline.fill('168');
  await expect(page.getByLabel('Weather field legend')).toBeVisible();
  await expect(timeline).toHaveValue('168');
  const select = async (name:string) => {
    await page.getByRole('button',{name:'Choose weather layer'}).click();
    await page.getByRole('dialog',{name:'Weather layers'}).getByRole('button',{name, exact:true}).click();
  };
  await select('Rain');
  await expect(page.locator('.stamp')).toContainText('0.2 mm/h');
  await expect(page.locator('.stamp')).toBeInViewport({ ratio: 1 });
  await expect(timeline).toHaveValue('168');
  await select('Waves');
  await expect(extend).toHaveCount(0);
  await expect(timeline).toHaveAttribute('max', '168');
  await expect(timeline).toHaveValue('168');
  await expect(page.locator('.stamp')).toContainText('No forecast for this time');
  await page.setViewportSize({width:320,height:568});
  const jump = page.locator('.stamp').getByRole('button', { name: 'Show nearest forecast' });
  await expect(jump).toBeInViewport({ratio: 1});
  await expect(jump).toContainText('+48h');
  await captureScreen(page,'gap-320-'+info.project.name);
  await jump.click();
  await expect(timeline).toHaveValue('48');
  await expect(page.locator('.stamp')).toContainText('1.5 m');
  await expect(jump).toHaveCount(0);
});