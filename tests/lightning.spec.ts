import { test, expect, type Page } from '@playwright/test';
import { captureChart } from './capture';

async function openWeather(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Pages', exact: true }).click();
  await page.getByRole('button', { name: 'Weather', exact: true }).click();
}

test('reported strikes draw at Now and clear when forecasting', async ({
  page,
}, info) => {
  await openWeather(page);
  const chart = page.locator('.chart');
  await expect(chart).toHaveAttribute('data-ready', 'true');
  const toggle = page.getByLabel('Observed lightning');
  await toggle.check();
  await expect(page.getByText('2 reported strikes')).toBeVisible();
  await expect(chart).toHaveAttribute('data-visible-strikes', '2');
  await captureChart(page, 'lightning-' + info.project.name);
  await page.getByRole('button', { name: 'Replay strikes' }).click();
  await expect(chart).toHaveAttribute('data-visible-strikes', '0');
  await page.getByRole('button', { name: 'Stop replay' }).click();
  await expect(chart).toHaveAttribute('data-visible-strikes', '2');
  await page.getByLabel('Viewing time').fill('6');
  await expect(chart).toHaveAttribute('data-visible-strikes', '0');
  await expect(
    page.getByText('Strike observations are available at Now'),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Back to now' }).click();
  await expect(chart).toHaveAttribute('data-visible-strikes', '2');
  await toggle.uncheck();
  await expect(chart).toHaveAttribute('data-visible-strikes', '0');
});

test('lightning-only feeds distinguish stale, malformed and empty frames', async ({
  page,
}) => {
  let stale = true;
  let malformed = false;
  await page.route('**/weather/manifest.json', (route) =>
    route.fulfill({
      json: {
        v: 1,
        source: 'Bench observations',
        layers: {
          lightning: {
            bounds: [-81, 8, -79, 11],
            frames: [
              {
                valid: new Date(
                  Date.now() - (stale ? 3600000 : 1000),
                ).toISOString(),
                url: 'strikes.json',
              },
            ],
          },
        },
      },
    }),
  );
  await page.route('**/weather/strikes.json', (route) =>
    route.fulfill({
      json: { points: malformed ? [[100, 65, new Date().toISOString()]] : [] },
    }),
  );
  await openWeather(page);
  await page.getByLabel('Observed lightning').check();
  await expect(page.getByText('No recent strike observations')).toBeVisible();
  stale = false;
  async function reopen() {
    await page.getByRole('button', { name: 'Pages', exact: true }).click();
    await page.getByRole('button', { name: 'Chart', exact: true }).click();
    await page.getByRole('button', { name: 'Pages', exact: true }).click();
    await page.getByRole('button', { name: 'Weather', exact: true }).click();
  }
  await reopen();
  await expect(
    page.getByText('No strikes reported in this frame'),
  ).toBeVisible();
  malformed = true;
  await reopen();
  await expect(page.getByText('Strike observations unavailable')).toBeVisible();
});

test('a displayed strike frame expires while the chart stays open', async ({
  page,
}) => {
  const time = new Date();
  await page.clock.install({ time });
  await page.clock.pauseAt(new Date(time.getTime() + 1000));
  const valid = new Date(time.getTime() - 14 * 60000).toISOString();
  await page.route('**/weather/manifest.json', (route) =>
    route.fulfill({
      json: {
        v: 1,
        source: 'Bench observations',
        layers: {
          lightning: {
            bounds: [-81, 8, -79, 11],
            frames: [{ valid, url: 'strikes.json' }],
          },
        },
      },
    }),
  );
  await page.route('**/weather/strikes.json', (route) =>
    route.fulfill({ json: { points: [[-79.91, 9.35, valid]] } }),
  );
  await openWeather(page);
  await page.getByLabel('Observed lightning').check();
  await expect(page.getByText('1 reported strike')).toBeVisible();
  await page.clock.fastForward(61000);
  await expect(page.getByText('No recent strike observations')).toBeVisible();
  await expect(page.locator('.chart')).toHaveAttribute(
    'data-visible-strikes',
    '0',
  );
});
