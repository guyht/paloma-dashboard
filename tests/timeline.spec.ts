import { test, expect } from '@playwright/test';
import { captureChart } from './capture';

test('scrub across recorded and forecast time while keeping the live vessel', async ({
  page,
}, info) => {
  await page.goto('/');
  const boat = page.getByLabel('Vessel position', { exact: true });
  await expect(boat).toBeVisible();
  await page.getByRole('button', { name: 'Pages' }).click();
  await page.getByRole('button', { name: 'Weather', exact: true }).click();
  const axis = page.getByLabel('Viewing time', { exact: true });
  await axis.focus();
  await axis.fill('-8');
  await expect(axis).toBeFocused();
  await expect(page.getByText('No recorded fix for this time')).toBeVisible();
  await expect(boat).toBeVisible();
  await axis.fill('6');
  await expect(page.getByText(/Forecast valid/)).toBeVisible();
  await expect(page.getByLabel('Direction arrows')).toBeChecked();
  await expect(boat).toBeVisible();
  await page.getByLabel('Pressure isobars').check();
  await expect(
    page.getByText('Pressure contours · 4 hPa interval'),
  ).toBeVisible();
  await expect(page.getByLabel('Weather field legend')).toContainText('wind');
  await page
    .locator('.weather-panel')
    .evaluate((panel) => (panel.scrollTop = 0));
  await captureChart(page, 'timeline-' + info.project.name);
  await page.getByRole('button', { name: 'Back to now' }).click();
  await expect(axis).toHaveValue('0');
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(axis).toHaveValue('6', { timeout: 5000 });
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
});

test('inspect a server-recorded fix and its matching instruments', async ({
  page,
}, info) => {
  await page.route('**/signalk/v2/api/history/values?**', (route) => {
    const q = new URL(route.request().url()).searchParams;
    const t = Date.parse(q.get('from')!) + 7200000;
    return route.fulfill({
      json: {
        context: q.get('context'),
        values: [
          { path: 'navigation.position' },
          { path: 'environment.depth.belowKeel' },
          { path: 'navigation.speedOverGround' },
          { path: 'environment.wind.speedTrue' },
        ],
        data: Array.from({ length: 181 }, (_, i) => {
          const seconds = (i - 120) * 10;
          return [
            new Date(t + seconds * 1000).toISOString(),
            [-79.99 + seconds * 0.00003, 9.38 + seconds * 0.000015],
            12.7,
            3.4,
            8.5,
          ];
        }),
      },
    });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Pages' }).click();
  await page.getByRole('button', { name: 'Weather', exact: true }).click();
  await page.getByLabel('Viewing time').fill('-2');
  await expect(page.getByText('Signal K history · 10 s samples')).toBeVisible();
  await expect(page.getByText('12.7 m', { exact: true })).toBeVisible();
  await captureChart(page, 'recorded-' + info.project.name);
  await expect(
    page.getByLabel('Vessel position', { exact: true }),
  ).toBeVisible();
});

test('forecast playback loops and recorded playback stops at now', async ({
  page,
}, info) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Pages' }).click();
  await page.getByRole('button', { name: 'Weather', exact: true }).click();
  const timeline = page.getByRole('region', {
    name: 'Weather and history timeline',
  });
  const slider = timeline.getByLabel('Viewing time');
  const play = timeline.getByRole('button', { name: 'Play', exact: true });
  const back = timeline.getByRole('button', { name: 'Back to now' });
  await expect(back).toHaveCount(0);
  await slider.fill('48');
  await expect(timeline.locator('time')).toContainText('UTC');
  await play.click();
  await expect(slider).toHaveValue('0');
  await expect(slider).toHaveValue('3');
  await slider.fill('15');
  await expect(play).toBeVisible();
  await captureChart(page, 'forecast-clock-' + info.project.name);
  await slider.fill('-1');
  await play.click();
  await expect(slider).toHaveValue('0');
  await expect(play).toBeVisible();
  await expect(back).toHaveCount(0);
  await expect(timeline.locator('time')).toHaveCount(0);
});
